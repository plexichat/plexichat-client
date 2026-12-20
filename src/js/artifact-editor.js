/**
 * Plexichat Code/Text Artifact Editor
 *
 * A live, collaborative editor for `file` / `upload` / text artifacts built on
 * CodeMirror 6. It:
 *   - maps an artifact's language to a CodeMirror language extension,
 *   - autosaves debounced edits over the WebSocket ARTIFACT_OP fabric (opcode 62)
 *     and persists them via PlexiAPI.updateArtifact,
 *   - applies remote edits with last-write-wins semantics (monotonic rev),
 *   - opens read-only when the user lacks the `artifact.edit` permission,
 *   - exposes a language switcher and a manual Save button.
 *
 * Entry points (called by the artifacts pane / G12's "Edit as text artifact"):
 *   window.openArtifactEditor(artifact)
 *   window.openArtifactEditorForAttachment(artifactId, message, attachmentId)
 */

import { EditorState } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
    bracketMatching,
    indentOnInput,
    syntaxHighlighting,
    defaultHighlightStyle,
    foldGutter,
} from "@codemirror/language";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { oneDark } from "@codemirror/theme-one-dark";
import { inertDialogSiblings } from "./ui/dialog-inert.js";
import { setEditorModalHidden } from "./artifact-editor-modal-aria.js";
import { syncEditorLiveStatus, syncEditorSaveStatus } from "./artifact-editor-live-aria.js";

var ArtifactEditor = (function () {
    "use strict";

    const MODAL_ID = "artifact-editor-modal";
    const AUTOSAVE_MS = 1000;

    // Languages supported by the backend editor.allowed_languages, mapped to a
    // CodeMirror language extension factory.
    const LANGUAGES = [
        { id: "python", label: "Python", ext: ["py", "pyw"], make: () => python() },
        { id: "javascript", label: "JavaScript", ext: ["js", "mjs", "cjs", "jsx"], make: () => javascript() },
        { id: "typescript", label: "TypeScript", ext: ["ts", "tsx"], make: () => javascript({ typescript: true }) },
        { id: "json", label: "JSON", ext: ["json"], make: () => json() },
        { id: "markdown", label: "Markdown", ext: ["md", "markdown"], make: () => markdown() },
        { id: "go", label: "Go", ext: ["go"], make: () => null },
        { id: "rust", label: "Rust", ext: ["rs"], make: () => null },
        { id: "sql", label: "SQL", ext: ["sql"], make: () => null },
        { id: "yaml", label: "YAML", ext: ["yml", "yaml"], make: () => null },
        { id: "html", label: "HTML", ext: ["html", "htm"], make: () => html() },
        { id: "css", label: "CSS", ext: ["css"], make: () => css() },
        { id: "plaintext", label: "Plain text", ext: ["txt"], make: () => null },
    ];

    // Mutable editor state for the currently-open artifact.
    const state = {
        artifact: null,
        artifactId: null,
        view: null,
        language: "plaintext",
        rev: 0,
        baseRev: 0,
        readOnly: false,
        saveTimer: null,
        dirty: false,
        subscribed: false,
        applyingRemote: false,
        closed: true,
        // Bumped on every open. An autosave captures it before awaiting the
        // REST write and only commits its broadcast/markSaved while it still
        // matches, so a save from a closed artifact cannot land in a reopened
        // editor (broadcasting the old payload under the new artifact id and
        // clearing the reopened artifact's dirty flag).
        openGeneration: 0,
        // Unsaved editor text stashed when a 409 conflict discards it, so the
        // user can recover their version via the "Copy my version" action
        // instead of losing it silently to last-write-wins.
        conflictCopy: null,
    };

    function $(id) {
        return document.getElementById(id);
    }

    function escapeHtmlText(text) {
        if (typeof window.escapeHtml === "function") return window.escapeHtml(text);
        return String(text == null ? "" : text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function languageById(id) {
        return LANGUAGES.find((l) => l.id === id) || null;
    }

    function languageByExtension(filename) {
        if (!filename) return null;
        const ext = String(filename).split(".").pop().toLowerCase();
        return LANGUAGES.find((l) => l.ext.indexOf(ext) !== -1) || null;
    }

    function detectLanguage(artifact) {
        if (!artifact) return "plaintext";
        const payload = artifact.payload || {};
        if (payload.language && languageById(payload.language)) {
            return payload.language;
        }
        if (payload.filename) {
            const byExt = languageByExtension(payload.filename);
            if (byExt) return byExt.id;
        }
        if (artifact.title) {
            const byExt = languageByExtension(artifact.title);
            if (byExt) return byExt.id;
        }
        return "plaintext";
    }

    function contentOf(artifact) {
        if (!artifact) return "";
        const payload = artifact.payload || {};
        if (typeof payload.content === "string") return payload.content;
        return "";
    }

    function artifactRev(artifact) {
        // The server keeps the authoritative monotonic revision in the
        // dedicated ``artifacts.rev`` column (migration 002) and echoes it at
        // the TOP level of REST responses and sync frames. Prefer it; the
        // payload-carried rev is only a fallback for legacy rows/older servers.
        // Restoring it on open lets the local rev chain continue across
        // sessions instead of restarting at 0 (which the server-side rev guard
        // would reject as stale once the artifact already has a revision).
        if (!artifact) return 0;
        const payload = artifact.payload || {};
        const raw = artifact.rev != null ? artifact.rev : payload.rev;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? n : 0;
    }

    function canEdit(artifact) {
        const me = window.AppState && window.AppState.currentUser;
        // M4: fail CLOSED when the viewer is unknown. Returning true here
        // would offer an edit UI the backend then rejects with 403; a
        // read-only surface backed by the server's own checks is the safe
        // default when AppState has not finished loading.
        if (!me) return false;
        const myId = String(me.id != null ? me.id : me.user_id);
        // Author can always edit their own artifact.
        if (artifact && String(artifact.author_id) === myId) return true;
        // Server permission `artifact.edit` overrides otherwise. Grant keys are
        // read from OWN properties only: a polluted Object.prototype that
        // supplies `artifact.edit` must not fabricate edit rights.
        const perms = me.permissions || me.server_permissions || {};
        if (typeof perms === "object"
            && Object.prototype.hasOwnProperty.call(perms, "artifact.edit")
            && perms["artifact.edit"]) return true;
        if (window.AppState && window.AppState.currentServer) {
            const sp = window.AppState.currentServer.permissions;
            if (sp && typeof sp === "object"
                && Object.prototype.hasOwnProperty.call(sp, "artifact.edit")
                && sp["artifact.edit"]) return true;
        }
        return false;
    }

    function themeIsDark() {
        const el = document.documentElement;
        if (el && el.classList.contains("theme-dark")) return true;
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta && /dark/.test(meta.content || "")) return true;
        return true; // client defaults to a dark surface; one-dark is the safe base
    }

    function buildExtensions() {
        const exts = [
            lineNumbers(),
            highlightActiveLineGutter(),
            highlightActiveLine(),
            history(),
            drawSelection(),
            indentOnInput(),
            bracketMatching(),
            foldGutter(),
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
            keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        ];
        const lang = languageById(state.language);
        const langExt = lang && lang.make ? lang.make() : null;
        if (langExt) exts.push(langExt);
        if (themeIsDark()) exts.push(oneDark);
        exts.push(
            EditorState.readOnly.of(state.readOnly),
            EditorView.editable.of(!state.readOnly),
            EditorView.updateListener.of((update) => {
                if (!update.docChanged) return;
                if (state.applyingRemote) return;
                onLocalChange();
            }),
        );
        return exts;
    }

    function renderEditor() {
        const host = $(MODAL_ID + "-editor");
        if (!host) return;
        host.innerHTML = "";
        const startState = EditorState.create({
            doc: contentOf(state.artifact),
            extensions: buildExtensions(),
        });
        if (state.view) {
            state.view.destroy();
            state.view = null;
        }
        state.view = new EditorView({ state: startState, parent: host });
        state.rev = state.baseRev = artifactRev(state.artifact);
    }

    function setLanguageSelector() {
        const sel = $(MODAL_ID + "-language");
        if (!sel) return;
        sel.innerHTML = LANGUAGES.map(
            (l) => `<option value="${l.id}">${escapeHtmlText(l.label)}</option>`,
        ).join("");
        sel.value = state.language;
        sel.disabled = state.readOnly;
        sel.onchange = () => switchLanguage(sel.value);
    }

    function switchLanguage(langId) {
        const lang = languageById(langId);
        if (!lang) return;
        state.language = langId;
        // Recreate the editor preserving current content and rev.
        renderEditor();
        markDirty();
    }

    function currentContent() {
        return state.view ? state.view.state.doc.toString() : contentOf(state.artifact);
    }

    function markDirty() {
        state.dirty = true;
        const badge = $(MODAL_ID + "-status");
        if (badge) {
            syncEditorSaveStatus(badge, "Unsaved changes");
            badge.className = "artifact-editor-status dirty";
        }
    }

    function markSaved(rev) {
        state.dirty = false;
        state.rev = rev;
        state.baseRev = rev;
        // A successful save resolves any pending conflict: the editor now
        // matches the persisted revision, so the recovery bar is stale.
        hideConflictBar();
        const badge = $(MODAL_ID + "-status");
        if (badge) {
            syncEditorSaveStatus(badge, "Saved");
            badge.className = "artifact-editor-status saved";
        }
    }

    // ---- Conflict recovery (409 discards local edits) ---------------------

    function showConflictBar() {
        const bar = $(MODAL_ID + "-conflict");
        if (bar) bar.classList.remove("hidden");
    }

    function hideConflictBar() {
        const bar = $(MODAL_ID + "-conflict");
        if (bar) bar.classList.add("hidden");
    }

    function copyConflictVersion() {
        const text = state.conflictCopy;
        if (text == null) return;
        // Route through the shared helper so the copy is awaited and reported
        // honestly; it carries the non-secure-context execCommand fallback this
        // handler used to inline.
        const copyFailure = "Could not copy - select the text manually before closing.";
        if (typeof window.copyToClipboard !== "function") {
            if (typeof window.showToast === "function") {
                window.showToast(copyFailure, "error");
            }
            return;
        }
        window
            .copyToClipboard(
                text,
                "Your unsaved version copied to the clipboard.",
                copyFailure,
            )
            .then((copied) => {
                if (copied) hideConflictBar();
            });
    }

    function markLive(actorId) {
        const badge = $(MODAL_ID + "-live");
        if (!badge) return;
        const me = window.AppState && window.AppState.currentUser;
        const who = actorId != null && String(actorId) !== String(me && me.id)
            ? "Remote edit received"
            : "Saved locally";
        syncEditorLiveStatus(badge, who);
        badge.className = "artifact-editor-live active";
        // Auto-fade the live indicator.
        if (badge._timer) clearTimeout(badge._timer);
        badge._timer = setTimeout(() => {
            badge.className = "artifact-editor-live";
            syncEditorLiveStatus(badge, "");
        }, 2500);
    }

    function onLocalChange() {
        markDirty();
        scheduleAutosave();
    }

    function scheduleAutosave() {
        if (state.saveTimer) clearTimeout(state.saveTimer);
        // The timer can outlive the artifact that armed it: reopening another
        // artifact used to leave it pending, so it fired against the reopened
        // editor and raced that artifact's own first save into a stale-rev 409
        // (which then overwrites the fresh edit with the server copy).
        const openGeneration = state.openGeneration;
        state.saveTimer = setTimeout(() => {
            state.saveTimer = null;
            if (openGeneration !== state.openGeneration) return;
            void autosave();
        }, AUTOSAVE_MS);
    }

    async function autosave() {
        if (state.readOnly || !state.artifactId) return;
        // A save can outlive the artifact that started it: closeEditor()
        // flushes it without awaiting, and another artifact can be opened
        // before the REST write returns. Capture the open generation so the
        // continuation only commits to the editor instance it serialized
        // instead of the reopened one.
        const openGeneration = state.openGeneration;
        const content = currentContent();
        const nextRev = state.rev + 1;
        const payload = {
            content: content,
            language: state.language,
            rev: nextRev,
        };
        // L45: persist via REST BEFORE broadcasting the WS op. Broadcasting
        // first let peers apply an op whose rev was not yet durable, so a
        // concurrent REST write from another tab could clobber it on reload
        // (lost update). Only ops that are already committed are fanned out.
        // Declared here, not inside the block below, because the durable-rev
        // read after the block needs the server's echoed rev. A block-scoped
        // ``const res`` there left the later read resolving to an undeclared
        // name, so a successful save threw ``ReferenceError: res is not
        // defined`` and never marked saved or broadcast the op.
        let res = null;
        if (typeof window.PlexiAPI !== "undefined" &&
            typeof window.PlexiAPI.updateArtifact === "function") {
            res = await window.PlexiAPI.updateArtifact(state.artifactId, {
                payload: payload,
                // Top-level expected rev: the server guards the write with an
                // atomic ``UPDATE ... WHERE rev = ?`` on the dedicated rev
                // column (migration 002) and advances the column by one in
                // the same statement. Sending the CURRENT rev (not nextRev)
                // makes a concurrent write from another tab fail the guard
                // with 409 instead of silently clobbering it.
                rev: state.rev,
            });
            // The editor was reopened while the write was in flight: the
            // response belongs to the artifact that started the save, not to
            // the one now on screen. Drop the continuation (the write itself
            // already persisted the old artifact's text).
            if (openGeneration !== state.openGeneration) return;
            if (res && res.error) {
                if (Number(res.error.code) === 409) {
                    // Rev guard: a newer revision is already persisted, so our
                    // write was rejected as stale. Re-fetch and re-base instead
                    // of retrying a stale rev forever.
                    try {
                        const fresh = await window.PlexiAPI.getArtifact(state.artifactId);
                        // A reopen during the refetch makes the fetched
                        // revision belong to the old artifact; applying it
                        // would overwrite the reopened editor's content/rev.
                        if (openGeneration !== state.openGeneration) return;
                        const freshArtifact = fresh && (fresh.artifact || fresh);
                        const freshRev = freshArtifact ? artifactRev(freshArtifact) : 0;
                        if (freshArtifact && freshRev >= nextRev) {
                            const freshPayload = freshArtifact.payload || {};
                            const freshContent =
                                typeof freshPayload.content === "string"
                                    ? freshPayload.content
                                    : null;
                            if (freshContent === currentContent()) {
                                // The persisted revision already holds exactly
                                // what we tried to save (e.g. a retry after a
                                // lost response): our write is durable.
                                markSaved(freshRev);
                                markLive(null);
                                return;
                            }
                            // LWW: the newer persisted revision wins. Sync the
                            // editor to it so local state cannot silently
                            // diverge from what reload would show. Stash the
                            // unsaved text first so the user can recover it
                            // via the conflict bar's "Copy my version" action
                            // instead of losing it to the overwrite.
                            state.conflictCopy = currentContent();
                            showConflictBar();
                            applyRemoteContent(freshContent, freshRev, freshPayload.language, null);
                            if (typeof window.showToast === "function") {
                                window.showToast(
                                    "Your edit conflicted with a newer revision and was not saved.",
                                    "warning",
                                );
                            }
                            return;
                        }
                    } catch {
                        // Re-fetch failed; fall through to the generic error.
                    }
                }
                if (typeof window.showToast === "function") {
                    window.showToast(
                        "Autosave failed: " + (res.error.message || "error"),
                        "error",
                    );
                }
                // Stay dirty so the edit is retried; do NOT broadcast an op
                // that was never persisted - peers would apply it and reload
                // would silently revert to the last committed state.
                return;
            }
        }
        // 2) Fan the (now durable) op out to live subscribers (last-write-wins).
        // The atomic guard advanced the column to exactly ``nextRev``; prefer
        // the server-echoed rev when present so the local chain stays in
        // lockstep with the column even if a future server changes the bump.
        const durableRev =
            res && typeof res.rev === "number"
                ? res.rev
                : res && res.artifact && typeof res.artifact.rev === "number"
                    ? res.artifact.rev
                    : nextRev;
        const broadcastPayload = Object.assign({}, payload, { rev: durableRev });
        if (typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.sendArtifactOp === "function") {
            window.WebSocketManager.sendArtifactOp(
                state.artifactId,
                "edit",
                broadcastPayload,
            );
        }
        markSaved(durableRev);
        markLive(null);
    }

    async function manualSave() {
        if (state.readOnly) {
            if (typeof window.showToast === "function") {
                window.showToast("This artifact is read-only.", "info");
            }
            return;
        }
        if (state.saveTimer) {
            clearTimeout(state.saveTimer);
            state.saveTimer = null;
        }
        await autosave();
        // autosave clears the dirty flag only when the write landed; a 409
        // conflict or an error leaves it set and has already surfaced its own
        // message, so do not also claim the artifact was saved.
        if (typeof window.showToast === "function" && !state.dirty) {
            window.showToast("Artifact saved.", "success");
        }
    }

    // ---- Remote op application (last-write-wins) ---------------------------

    function handleRemoteOp(artifactId, actorId, op) {
        if (state.closed) return;
        if (String(artifactId) !== String(state.artifactId)) return;
        if (!op || op.op_type !== "edit") return;
        // Ack protocol defense-in-depth: an op carrying THIS tab's WS
        // client_id is our own edit echoed back - never re-apply it.
        const wsClientId = window.WebSocketManager && window.WebSocketManager.clientId;
        if (
            op.client_id != null &&
            wsClientId &&
            String(op.client_id) === String(wsClientId)
        ) {
            return;
        }
        const incomingRev = Number(op.rev) || 0;
        // Only apply if the remote revision is strictly newer.
        if (incomingRev <= state.rev) return;
        applyRemoteContent(op.content, incomingRev, op.language, actorId);
    }

    function handleRemoteSync(artifactId, snapshot) {
        if (state.closed) return;
        if (String(artifactId) !== String(state.artifactId)) return;
        if (!snapshot) return;
        const incomingRev = Number(snapshot.rev) || 0;
        // A sync that is not newer than our local rev carries nothing new.
        if (incomingRev <= state.rev) return;
        const content = typeof snapshot.content === "string" ? snapshot.content : null;
        applyRemoteContent(content, incomingRev, snapshot.language, null);
    }

    async function handleRemoteRejected(artifactId, frame) {
        // The gateway dropped our edit op as stale (rev older than the
        // committed revision) and echoed it back via ARTIFACT_OP_REJECTED
        // (opcode 68). The op was never persisted or relayed, so peers did
        // not apply it; re-fetch and re-base so this tab converges on the
        // committed revision instead of believing its op landed.
        if (state.closed) return;
        if (String(artifactId) !== String(state.artifactId)) return;
        if (!frame) return;
        // Only react to rejections of THIS tab's own op - the frame echoes
        // the offending op with our client_id. Another tab's rejection is
        // that tab's to resolve.
        const op = frame.op;
        const wsClientId = window.WebSocketManager && window.WebSocketManager.clientId;
        if (
            !op || op.client_id == null || !wsClientId ||
            String(op.client_id) !== String(wsClientId)
        ) {
            return;
        }
        const rejectedRev = Number(op.rev) || 0;
        // If a later autosave already committed past the rejected op, our
        // local state is ahead of it - nothing to re-base.
        if (rejectedRev < state.rev) return;
        // The refetch below can outlive this editor instance: reopening
        // another artifact while it is in flight must not let the old
        // artifact's committed revision overwrite the reopened one.
        const openGeneration = state.openGeneration;
        try {
            const fresh = await window.PlexiAPI.getArtifact(state.artifactId);
            if (openGeneration !== state.openGeneration) return;
            const freshArtifact = fresh && (fresh.artifact || fresh);
            if (!freshArtifact) return;
            const freshRev = artifactRev(freshArtifact);
            if (freshRev <= state.rev) return; // nothing newer persisted
            const freshPayload = freshArtifact.payload || {};
            const freshContent =
                typeof freshPayload.content === "string"
                    ? freshPayload.content
                    : null;
            if (freshContent != null && freshContent !== currentContent()) {
                // LWW: the committed revision wins. Stash our pending text so
                // the user can recover it via the conflict bar, exactly like
                // the REST 409 path.
                state.conflictCopy = currentContent();
                showConflictBar();
                applyRemoteContent(freshContent, freshRev, freshPayload.language, null);
                if (typeof window.showToast === "function") {
                    window.showToast(
                        "A newer revision was saved while your edit was pending; your edit was not applied.",
                        "warning",
                    );
                }
            } else {
                // Persisted content matches (or is unknown); adopt its rev.
                applyRemoteContent(freshContent, freshRev, freshPayload.language, null);
            }
        } catch {
            // Best-effort: a failed re-fetch leaves the editor as-is; the
            // next autosave will surface any real conflict.
        }
    }

    function applyRemoteContent(content, rev, language, actorId) {
        if (!state.view) return;
        if (typeof content === "string" && content !== currentContent()) {
            state.applyingRemote = true;
            state.view.dispatch({
                changes: { from: 0, to: state.view.state.doc.length, insert: content },
            });
            state.applyingRemote = false;
        }
        if (language && languageById(language) && language !== state.language) {
            state.language = language;
            renderEditor();
        }
        state.rev = rev;
        state.baseRev = rev;
        markLive(actorId);
        const badge = $(MODAL_ID + "-status");
        if (badge) {
            syncEditorSaveStatus(badge, "Synced");
            badge.className = "artifact-editor-status saved";
        }
    }

    // ---- Modal lifecycle ---------------------------------------------------

    let restoreInert = () => {};

    function ensureModal() {
        if ($(MODAL_ID)) return;
        const modal = document.createElement("div");
        modal.id = MODAL_ID;
        modal.className = "modal artifact-editor-modal hidden";
        modal.innerHTML = `
            <div class="modal-overlay" data-close></div>
            <div class="modal-content artifact-editor-content" role="dialog" aria-modal="true" aria-labelledby="${MODAL_ID}-title">
                <div class="modal-header artifact-editor-header modal-header-has-close">
                    <div class="artifact-editor-title-wrap">
                        <i class="ph ph-code"></i>
                        <h2 id="${MODAL_ID}-title">Artifact Editor</h2>
                    </div>
                    <div class="artifact-editor-header-actions">
                        <span id="${MODAL_ID}-live" class="artifact-editor-live"></span>
                        <button class="icon-btn" data-close title="Close" aria-label="Close"><i class="ph ph-x"></i></button>
                    </div>
                </div>
                <div class="artifact-editor-toolbar" role="toolbar" aria-label="Editor tools">
                    <label class="artifact-editor-field">
                        <span>Language</span>
                        <select id="${MODAL_ID}-language" class="form-input" aria-label="Language"></select>
                    </label>
                    <span id="${MODAL_ID}-status" class="artifact-editor-status" role="status" aria-live="polite" aria-atomic="true"></span>
                    <div class="artifact-editor-toolbar-spacer"></div>
                    <button id="${MODAL_ID}-save" class="btn btn-primary" type="button" aria-keyshortcuts="Control+S Meta+S">
                        <i class="ph ph-floppy-disk"></i> Save
                    </button>
                </div>
                <div id="${MODAL_ID}-conflict" class="artifact-editor-conflict hidden">
                    <i class="ph ph-warning"></i>
                    <span class="artifact-editor-conflict-msg">
                        Your unsaved changes conflicted with a newer revision and were
                        not saved. The newer version is shown below.
                    </span>
                    <button
                        id="${MODAL_ID}-conflict-copy"
                        class="btn btn-secondary btn-sm"
                        type="button"
                    >
                        <i class="ph ph-copy"></i> Copy my version
                    </button>
                </div>
                <div id="${MODAL_ID}-editor" class="artifact-editor-body"></div>
            </div>
        `;
        modal.setAttribute("role", "dialog");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("aria-label", "Code editor");
        document.body.appendChild(modal);

        const saveBtn = modal.querySelector("#" + MODAL_ID + "-save");
        if (saveBtn) saveBtn.addEventListener("click", () => void manualSave());

        const conflictCopyBtn = modal.querySelector("#" + MODAL_ID + "-conflict-copy");
        if (conflictCopyBtn) {
            conflictCopyBtn.addEventListener("click", () => void copyConflictVersion());
        }

        const overlay = modal.querySelector(".modal-overlay");
        if (overlay) overlay.addEventListener("click", () => closeEditor());

        const closeBtns = modal.querySelectorAll("[data-close]");
        closeBtns.forEach((b) => b.addEventListener("click", () => closeEditor()));

        document.addEventListener("keydown", onKeydown);
    }

    function onKeydown(e) {
        if (state.closed) return;
        if ((e.ctrlKey || e.metaKey) && e.key === "s") {
            e.preventDefault();
            void manualSave();
        } else if (e.key === "Escape") {
            closeEditor();
        }
    }

    function openEditor(artifact) {
        if (!artifact || artifact.id == null) {
            if (typeof window.showToast === "function") {
                window.showToast("Cannot open editor: missing artifact.", "error");
            }
            return;
        }
        // A pending debounced save belongs to the artifact being replaced:
        // flush it now. Clearing the timer alone dropped the last keystrokes,
        // while letting it fire later saved the reopened artifact. autosave()
        // captures the outgoing artifact's content and rev synchronously, and
        // the open-generation guard drops its continuation after the switch.
        if (state.saveTimer) {
            clearTimeout(state.saveTimer);
            state.saveTimer = null;
            if (!state.readOnly && state.artifactId) void autosave();
        }
        state.artifact = artifact;
        state.artifactId = artifact.id;
        state.readOnly = !canEdit(artifact);
        state.language = detectLanguage(artifact);
        state.closed = false;
        // A reopen is a new editor generation: a save still in flight for the
        // previous artifact must not broadcast its payload here or clear this
        // artifact's dirty flag. The reopened artifact also has nothing
        // unsaved yet.
        state.openGeneration = (state.openGeneration || 0) + 1;
        state.dirty = false;
        state.saveTimer = null;
        state.conflictCopy = null;
        hideConflictBar();

        ensureModal();
        const modal = $(MODAL_ID);
        if (!modal) return;

        const titleEl = $(MODAL_ID + "-title");
        if (titleEl) titleEl.textContent = artifact.title || ("Artifact #" + artifact.id);

        const saveBtn = $(MODAL_ID + "-save");
        if (saveBtn) {
            saveBtn.classList.toggle("hidden", state.readOnly);
            saveBtn.disabled = state.readOnly;
        }

        setLanguageSelector();
        renderEditor();

        const badge = $(MODAL_ID + "-status");
        if (badge) {
            syncEditorSaveStatus(badge, state.readOnly ? "Read-only" : "Saved");
            badge.className = "artifact-editor-status " + (state.readOnly ? "readonly" : "saved");
        }
        const live = $(MODAL_ID + "-live");
        if (live) {
            syncEditorLiveStatus(live, "");
            live.className = "artifact-editor-live";
        }

        setEditorModalHidden(modal, false);
        restoreInert = inertDialogSiblings(modal);

        // Subscribe to live ops for this artifact. A throwing send (or a
        // throwing WebSocketManager accessor) must not abort the open:
        // the capability check stays inside the try, and `subscribed`
        // only flips on a landed subscribe so close does not unsubscribe
        // a subscription that never reached the server.
        try {
            if (typeof window.WebSocketManager !== "undefined" &&
                typeof window.WebSocketManager.subscribeArtifact === "function") {
                window.WebSocketManager.subscribeArtifact(state.artifactId);
                state.subscribed = true;
            }
        } catch (error) {
            console.warn("[ArtifactEditor] subscribeArtifact failed:", error);
        }

        // Focus the editor for editing.
        if (!state.readOnly && state.view) {
            setTimeout(() => state.view.focus(), 50);
        }
    }

    function closeEditor() {
        if (state.closed) return;
        // Flush any pending autosave before closing (audit H2: clearing
        // the timer alone DROPPED the pending 1s-debounced edit, so the
        // user's last keystrokes were lost on every modal close).
        if (state.saveTimer) {
            clearTimeout(state.saveTimer);
            state.saveTimer = null;
            if (!state.readOnly && state.artifactId) {
                void autosave();
            }
        }
        if (state.subscribed && state.artifactId) {
            // A throwing unsubscribe send (or accessor) must not abort
            // teardown: the flag clear below always runs, and view
            // destruction, modal hiding and inert restore proceed.
            try {
                if (typeof window.WebSocketManager !== "undefined" &&
                    typeof window.WebSocketManager.unsubscribeArtifact === "function") {
                    window.WebSocketManager.unsubscribeArtifact(state.artifactId);
                }
            } catch (error) {
                console.warn("[ArtifactEditor] unsubscribeArtifact failed:", error);
            }
            state.subscribed = false;
        }
        if (state.view) {
            state.view.destroy();
            state.view = null;
        }
        state.closed = true;
        state.artifactId = null;
        state.artifact = null;
        state.conflictCopy = null;
        hideConflictBar();
        const modal = $(MODAL_ID);
        if (modal) setEditorModalHidden(modal, true);
        restoreInert();
        restoreInert = () => {};
        document.removeEventListener("keydown", onKeydown);
    }

    async function openFromArtifactId(artifactId, message, attachmentId) {
        if (typeof window.PlexiAPI === "undefined" ||
            typeof window.PlexiAPI.getArtifact !== "function") {
            if (typeof window.showToast === "function") {
                window.showToast("Artifact API unavailable.", "error");
            }
            return;
        }
        const result = await window.PlexiAPI.getArtifact(artifactId);
        if (result && result.error) {
            if (typeof window.showToast === "function") {
                window.showToast(
                    "Failed to load artifact: " + (result.error.message || "error"),
                    "error",
                );
            }
            return;
        }
        const artifact = result && (result.artifact || result);
        if (attachmentId && artifact && artifact.payload) {
            // Prefer the attachment's captured content if present.
            artifact.payload._attachment_id = attachmentId;
        }
        openEditor(artifact);
    }

    function init() {
        // Expose to window for cross-chunk access (G12 calls this directly).
        window.openArtifactEditor = openEditor;
        window.openArtifactEditorForAttachment = openFromArtifactId;
        if (!window.ArtifactEditor) window.ArtifactEditor = ArtifactEditor;
    }

    return {
        init,
        open: openEditor,
        openForAttachment: openFromArtifactId,
        close: closeEditor,
        handleRemoteOp,
        handleRemoteSync,
        handleRemoteRejected,
    };
})();

window.ArtifactEditor = ArtifactEditor;

export { ArtifactEditor };
