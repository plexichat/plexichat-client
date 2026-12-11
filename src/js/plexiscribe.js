/**
 * Plexiscribe WYSIWYG Document Editor
 *
 * A full word processor artifact for Plexichat with a ribbon toolbar, page
 * layout, find/replace, undo/redo, font library (30+ fonts), paragraph
 * styles, export (HTML/PDF/MD/TXT), and real-time collaboration via the
 * same WebSocket fabric used by the whiteboard and code editor.
 *
 * Entry points (called by the artifacts pane / G12 create flow):
 *   window.openPlexiscribe(artifact)
 *   window.createPlexiscribe(scope?)
 */

import { loadFromPlexiscribe } from './plexiscribe/document.js';
import { createOtClient, diffBlocks, normalizeBlocks } from './plexiscribe/ot.js';
import { exportToMarkdown, downloadBlob } from './plexiscribe/export.js';
import {
  toggleInlineElement,
  applyInlineStyle,
  formatBlock as formatBlockCommand,
  setBlockAlign,
  toggleList,
  indentBlock,
  outdentBlock,
  insertHorizontalRule,
} from './plexiscribe/format.js';
import { sanitizeExportedHtml } from './plexiscribe/export-sanitize.js';
import { escapeHtml } from './ui/sanitize.js';
import { openSafePrintWindow } from './ui/safe-popup.js';
import { createFindReplace } from './plexiscribe/findreplace.js';
import { createPersistUi } from './plexiscribe/persist.js';
import { createModalUi } from './plexiscribe/modal-ui.js';
import { createHistoryUi } from './plexiscribe/history-ui.js';
import { createAnnotations } from './plexiscribe/annotations.js';
import { createHomeCommands } from './plexiscribe/home-commands.js';
import { createNotesUi } from './plexiscribe/notes-ui.js';
import { insertPageBreak as insertPageBreakCommand, preparePageBreaks } from './plexiscribe/page-layout.js';

var PlexiscribeManager = (function () {
  "use strict";

  const MODAL_ID = "plexiscribe-modal";
  const SNAPSHOT_INTERVAL_MS = 10000;
  const AUTO_SAVE_INTERVAL_MS = 30000;
  const PHOSPHOR_ICON = "ph-file-text";

  const state = {
    artifact: null,
    artifactId: null,
    editor: null,
    readOnly: false,
    subscribed: false,
    closed: true,
    snapshotTimer: null,
    autoSaveTimer: null,
    saveTimer: null,
    emitTimer: null,
    mutationObserver: null,
    otClient: null,
    peers: new Map(),
    undoStack: [],
    redoStack: [],
    lastUndoPush: 0,
    wordCount: 0,
    charCount: 0,
    pageCount: 1,
    currentPage: 1,
    language: (typeof navigator !== "undefined" && navigator.language) || "en-US",
    saving: false,
    saveFailed: false,
    zoom: 100,
    showRuler: true,
    darkMode: true,
    currentStyle: "Body_Text",
    // Page setup: paper size, orientation, and margins (mm) applied to the
    // editor page element. Mirrors the Word Layout tab.
    pageSize: "A4",
    orientation: "portrait",
    margins: 20,
    // Bounded persistence: snapshots are only flushed when the document has
    // actually changed since the last flush, and the last applied op sequence
    // is recorded so a reload can resume replay from the right point instead
    // of re-applying the whole (capped) op log.
    dirty: false,
    lastAppliedSeq: 0,
    // Comments (durable, per-document) and tracked-changes (suggestion) mode.
    comments: [],
    trackChanges: false,
    // While track-changes is on we keep a per-block text baseline; toggling it
    // off diffs the baseline against the live document and renders <ins>/<del>
    // markers that accept/reject then resolve.
    trackBaseline: null,
    trackRecords: [],
    // Page header/footer text, repeated on every printed/exported page.
    headerText: "",
    footerText: "",
    // Footnotes/endnotes: navigation is wired once per editor instance.
    noteNavWired: false,
  };

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtmlText(text) {
    // The artifact title and the user-editable header/footer are written into
    // a downloaded HTML file and a print document below. Use the statically
    // imported escaper: the mutable window.escapeHtml bridge can be replaced
    // by a page script (or DOM clobbering), which would turn a crafted title
    // into live markup in those documents.
    return escapeHtml(text);
  }

  function currentUserId() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return null;
    return String(me.id != null ? me.id : me.user_id);
  }

  function currentUserName() {
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return "You";
    return me.username || me.display_name || ("User " + currentUserId());
  }

  function canEdit(artifact) {
    // Prefer the server's authoritative per-artifact projection when present;
    // it is computed by the exact authorization path that enforces edits.
    // Grants are read from OWN properties only so a polluted prototype cannot
    // invent edit rights via inherited `can_edit` / `artifact.edit` keys.
    if (artifact && artifact.my_permissions && typeof artifact.my_permissions === "object") {
      return Object.prototype.hasOwnProperty.call(artifact.my_permissions, "can_edit")
        && artifact.my_permissions.can_edit === true;
    }
    const me = window.AppState && window.AppState.currentUser;
    if (!me) return false; // fail closed: unknown user is never editable
    const myId = currentUserId();
    if (artifact && String(artifact.author_id) === myId) return true;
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

  function loadFonts() {
    // Intentionally does not load external webfonts. Fetching fonts from
    // fonts.googleapis.com would leak document-editing usage to Google and
    // break air-gapped/offline self-hosted deployments. The font picker still
    // lists the catalog; faces not present on the device fall back to the UI
    // font stack.
  }

  function resolveScope(scope) {
    if (scope && (scope.conversation_id || scope.server_id || scope.channel_id)) {
      return Object.assign({}, scope);
    }
    var channel = window.AppState && window.AppState.currentChannel;
    var server = window.AppState && window.AppState.currentServer;
    var serverId = server && server.id ? server.id : channel && channel.server_id;
    var channelType = channel && channel.channel_type;
    var isDM = channelType === "dm" || channelType === "group_dm" || channelType === "notes" || !serverId || String(serverId) === "0";
    if (isDM && channel) return { conversation_id: channel.id };
    var out = {};
    if (serverId) out.server_id = serverId;
    if (channel) out.channel_id = channel.id;
    return out;
  }

  // ---- Event Handlers ----

  function onEditorChange() {
    updateWordCount();
    pushUndoSnapshot();
    if (!state.readOnly) {
      state.dirty = true;
      updateStatusBar();
      clearTimeout(state.saveTimer);
      state.saveTimer = setTimeout(persistSnapshot, AUTO_SAVE_INTERVAL_MS);
      emitGranularOps();
    }
  }

  // ---- Operational transform (character-level co-editing) ----
  //
  // The block model (``state.otClient.doc``) is the source of truth. On each
  // local edit we diff the new DOM content against the model, turn the diff
  // into granular ops (character-level text ops keyed by stable block id plus
  // structural block ops), apply them optimistically, and ship them over the
  // gateway (opcode 62). Peers transform incoming ops against their own
  // pending queue before applying, so concurrent edits merge instead of
  // clobbering — see plexiscribe/ot.js.

  // OT ops are keyed on the TAB's WebSocket clientId, not the user id: with
  // per-tab ids, an op echoed from another tab of the SAME user carries a
  // different client_id and is applied as a remote edit (transformed against
  // our pending queue) instead of being mistaken for one of our own acks and
  // discarded. Our own acks still carry this tab's id, so acknowledgement
  // matching in ot.js receiveRemote keeps working unchanged.
  function getOtClientId() {
    var wsClientId = window.WebSocketManager && window.WebSocketManager.clientId;
    return String(wsClientId || currentUserId() || "anon");
  }

  function ensureOtClient() {
    if (state.otClient) return;
    const blocks = state.editor
      ? normalizeBlocks(state.editor.getContent().blocks)
      : [];
    state.otClient = createOtClient(getOtClientId(), { blocks });
  }

  function emitGranularOps() {
    if (state.readOnly || state.closed || !state.artifactId || !state.editor) return;
    ensureOtClient();
    const newBlocks = state.editor.getContent().blocks;
    const ops = diffBlocks(state.otClient.doc.blocks, newBlocks);
    for (const op of ops) {
      const full = state.otClient.localOp(op);
      sendLocalOp(full);
    }
  }

  function sendLocalOp(op) {
    if (
      typeof window.WebSocketManager === "undefined" ||
      typeof window.WebSocketManager.sendArtifactOp !== "function"
    ) {
      return;
    }
    // The wire op must not carry the private base snapshot.
    const wireOp = Object.assign({}, op);
    delete wireOp._base;
    window.WebSocketManager.sendArtifactOp(state.artifactId, wireOp.op_type, wireOp);
  }

  // Inline formatting (bold/italic/color/...) mutates the DOM through
  // Selection/Range primitives that never fire an ``input`` event, so a
  // MutationObserver watches for those programmatic changes and emits granular
  // ``set_marks`` ops. Typing already emits via the ``input`` listener; the
  // diff is idempotent so overlapping notifications produce no extra ops.
  function observeEditorMutations() {
    if (typeof MutationObserver === "undefined" || !state.editor || !state.editor.element) return;
    if (state.mutationObserver) state.mutationObserver.disconnect();
    state.mutationObserver = new MutationObserver(function () {
      clearTimeout(state.emitTimer);
      state.emitTimer = setTimeout(emitGranularOps, 50);
    });
    state.mutationObserver.observe(state.editor.element, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function onEditorKeydown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      persistSnapshot();
      if (typeof window.showToast === "function") {
        window.showToast("Document saved", "success");
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "b") {
      e.preventDefault();
      toggleBold();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "i") {
      e.preventDefault();
      toggleItalic();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "u") {
      e.preventDefault();
      toggleUnderline();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "z") {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "y") {
      e.preventDefault();
      redo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "f") {
      e.preventDefault();
      openFindReplace(false);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "h") {
      e.preventDefault();
      openFindReplace(true);
    }
    if (e.key === "Escape") {
      closeFindReplace();
    }
  }

  // ---- Text Formatting ----

  function applyStyle(command, value) {
    if (state.readOnly || !state.editor) return;
    pushUndoSnapshot();
    state.editor.element.focus();
    var editorEl = state.editor.element;

    switch (command) {
      case "bold":
      case "italic":
      case "underline":
      case "strikeThrough":
      case "superscript":
      case "subscript":
        toggleInlineElement(command, editorEl);
        break;
      case "foreColor":
      case "hiliteColor":
      case "fontName":
      case "fontSize":
        applyInlineStyle(command, value, editorEl);
        break;
      case "formatBlock":
        formatBlockCommand(value, editorEl);
        break;
      case "justifyLeft":
        setBlockAlign("left", editorEl);
        break;
      case "justifyCenter":
        setBlockAlign("center", editorEl);
        break;
      case "justifyRight":
        setBlockAlign("right", editorEl);
        break;
      case "justifyFull":
        setBlockAlign("justify", editorEl);
        break;
      case "insertUnorderedList":
        toggleList("ul", editorEl);
        break;
      case "insertOrderedList":
        toggleList("ol", editorEl);
        break;
      case "indent":
        indentBlock(editorEl);
        break;
      case "outdent":
        outdentBlock(editorEl);
        break;
      case "insertHorizontalRule":
        insertHorizontalRule();
        break;
      default:
        break;
    }
  }

  function toggleBold() { applyStyle("bold"); }
  function toggleItalic() { applyStyle("italic"); }
  function toggleUnderline() { applyStyle("underline"); }

  // ---- Undo / Redo ----

  function updateWordCount() {
    if (!state.editor) return;
    var text = state.editor.element.innerText || "";
    state.wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    state.charCount = text.length;
    updateStatusBar();
  }

  // ---- Undo / Redo ----

  function updateUndoButtons() {
    var undoBtn = $(MODAL_ID + "-undo");
    var redoBtn = $(MODAL_ID + "-redo");
    if (undoBtn) undoBtn.disabled = state.undoStack.length === 0 || state.readOnly;
    if (redoBtn) redoBtn.disabled = state.redoStack.length === 0 || state.readOnly;
  }

  // Record a document snapshot for undo. Coalesces rapid keystrokes into one
  // undo step and caps history so long sessions stay bounded. Called on user
  // input (typing/paste) and on formatting commands via ``applyStyle``. Remote
  // op application goes through ``renderFromModel`` and intentionally does NOT
  // push here, so a peer's edit is never accidentally undone by local undo.
  function pushUndoSnapshot() {
    if (!state.editor || !state.editor.element) return;
    var html = state.editor.element.innerHTML;
    var top = state.undoStack[state.undoStack.length - 1];
    if (top === html) return;
    var now = Date.now();
    if (state.lastUndoPush && now - state.lastUndoPush < 400 && state.undoStack.length) {
      state.undoStack[state.undoStack.length - 1] = html;
    } else {
      state.undoStack.push(html);
      if (state.undoStack.length > 100) state.undoStack.shift();
    }
    state.lastUndoPush = now;
    state.redoStack = [];
    updateUndoButtons();
  }

  // After the DOM is restored from undo/redo history, bring the OT block model
  // back in line so subsequent edits diff against the restored document.
  function resyncOtFromDom() {
    if (!state.editor) return;
    ensureOtClient();
    state.otClient.replaceAll(normalizeBlocks(state.editor.getContent().blocks));
    updateWordCount();
  }

  function undo() {
    if (state.undoStack.length === 0 || !state.editor) return;
    var editor = state.editor;
    state.redoStack.push(editor.element.innerHTML);
    editor.element.innerHTML = state.undoStack.pop();
    editor.element.focus();
    resyncOtFromDom();
    updateUndoButtons();
    updateStatusBar();
    if (!state.readOnly) persistSnapshot();
  }

  function redo() {
    if (state.redoStack.length === 0 || !state.editor) return;
    var editor = state.editor;
    state.undoStack.push(editor.element.innerHTML);
    editor.element.innerHTML = state.redoStack.pop();
    editor.element.focus();
    resyncOtFromDom();
    updateUndoButtons();
    updateStatusBar();
    if (!state.readOnly) persistSnapshot();
  }


  // ---- Open / Create / Close ----

  function openPlexiscribe(artifact, opts) {
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Cannot open: missing artifact.", "error");
      }
      return;
    }
    if (artifact.artifact_type && artifact.artifact_type !== "plexiscribe") {
      if (typeof window.showToast === "function") {
        window.showToast("That artifact is not a Plexiscribe document.", "info");
      }
      return;
    }

    state.artifact = artifact;
    state.artifactId = artifact.id;
    state.readOnly = !canEdit(artifact);
    state.closed = false;
    state.undoStack = [];
    state.redoStack = [];
    state.peers = new Map();
    loadCommentsFromPayload(artifact);
    loadHeaderFooterFromPayload(artifact);

    ensureModal(opts);

    if (typeof window.ArtifactPanel !== "undefined" &&
        typeof window.ArtifactPanel.openPanel === "function") {
      window.ArtifactPanel.openPanel(MODAL_ID);
    }

    if (!state.readOnly) {
      startSnapshotTimer();
    }

    // Resume replay from the snapshot's recorded op seq so a reload only
    // re-applies changes made after the last snapshot instead of the full
    // (capped) op log.
    var baseSeq = 0;
    var pl = artifact && artifact.payload;
    if (pl && pl.seq != null) baseSeq = Number(pl.seq) || 0;
    state.lastAppliedSeq = baseSeq;

    // A throwing send (or a throwing WebSocketManager accessor) must
    // not abort the open: the capability check stays inside the try,
    // and `subscribed` only flips on a landed subscribe so close does
    // not unsubscribe a subscription that never reached the server.
    try {
      if (typeof window.WebSocketManager !== "undefined" &&
          typeof window.WebSocketManager.subscribeArtifact === "function") {
        window.WebSocketManager.subscribeArtifact(state.artifactId, baseSeq);
        state.subscribed = true;
      }
    } catch (error) {
      console.warn("[Plexiscribe] subscribeArtifact failed:", error);
    }
  }

  async function createPlexiscribe(scope) {
    if (typeof window.PlexiAPI === "undefined" ||
        typeof window.PlexiAPI.createArtifact !== "function") {
      if (typeof window.showToast === "function") {
        window.showToast("Artifact API unavailable.", "error");
      }
      return;
    }

    var target = resolveScope(scope);
    var titled = (currentUserName() || "User") + "'s Document";
    var emptyDoc = JSON.stringify({
      version: 1,
      created_at: Date.now(),
      metadata: { author_id: currentUserId(), author_name: currentUserName(), word_count: 0 },
      document: { content_html: "" },
      media: [],
    });

    var body = Object.assign({}, target, {
      artifact_type: "plexiscribe",
      title: titled,
      summary: "Plexiscribe document",
      status: "completed",
      payload: { document: emptyDoc },
    });

    var res = await window.PlexiAPI.createArtifact(body);
    if (res && res.error) {
      if (typeof window.showToast === "function") {
        window.showToast("Could not create: " + (res.error.message || "forbidden"), "error");
      }
      return;
    }
    var artifact = res && (res.artifact || res);
    if (!artifact || artifact.id == null) {
      if (typeof window.showToast === "function") {
        window.showToast("Created but no id returned.", "error");
      }
      return;
    }
    if (typeof window.ArtifactsPane !== "undefined" &&
        typeof window.ArtifactsPane.refresh === "function") {
      window.ArtifactsPane.refresh();
    }
    openPlexiscribe(artifact);
  }

  function closePlexiscribe() {
    if (state.closed) return;
    if (state.snapshotTimer) {
      clearInterval(state.snapshotTimer);
      state.snapshotTimer = null;
    }
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    if (state.emitTimer) {
      clearTimeout(state.emitTimer);
      state.emitTimer = null;
    }
    if (state.mutationObserver) {
      state.mutationObserver.disconnect();
      state.mutationObserver = null;
    }

    // Flush a queued per-keystroke note write before the document switches.
    // If no note write was pending, fall back to the normal dirty flush.
    const flushedNoteSave =
      typeof __ctx.flushNoteSaves === "function" ? __ctx.flushNoteSaves() : false;
    if (!flushedNoteSave && state.artifactId && !state.readOnly) {
      persistSnapshot();
    }

    if (state.subscribed && state.artifactId) {
      // A throwing unsubscribe send (or accessor) must not abort
      // teardown: the flag clear below always runs, and the peer /
      // panel cleanup that follows still proceeds.
      try {
        if (typeof window.WebSocketManager !== "undefined" &&
            typeof window.WebSocketManager.unsubscribeArtifact === "function") {
          window.WebSocketManager.unsubscribeArtifact(state.artifactId);
        }
      } catch (error) {
        console.warn("[Plexiscribe] unsubscribeArtifact failed:", error);
      }
      state.subscribed = false;
    }

    state.peers = new Map();
    state.closed = true;
    state.artifactId = null;
    state.artifact = null;
    state.editor = null;
    state.noteNavWired = false;

    if (typeof window.ArtifactPanel !== "undefined" &&
        typeof window.ArtifactPanel.closePanel === "function") {
      window.ArtifactPanel.closePanel(MODAL_ID);
    } else {
      var modal = $(MODAL_ID);
      if (modal) {
        modal.classList.add("hidden");
        modal.setAttribute("aria-hidden", "true");
      }
    }
  }

   // ---- Export ----

   async function exportDocument(format) {
     if (!state.artifactId) return;
     try {
       if (typeof window.PlexiAPI !== "undefined" &&
           typeof window.PlexiAPI.exportArtifact === "function") {
         var res = await window.PlexiAPI.exportArtifact(state.artifactId, format);
         if (res && !res.error && res.data) {
           try {
             var byteChars = atob(res.data);
             var byteNums = new Array(byteChars.length);
             for (var i = 0; i < byteChars.length; i++) byteNums[i] = byteChars.charCodeAt(i);
             var byteArr = new Uint8Array(byteNums);
             var blob = new Blob([byteArr], { type: res.content_type || "application/octet-stream" });
             var url = URL.createObjectURL(blob);
             var a = document.createElement("a");
             a.href = url;
             a.download = res.filename || ("document." + format);
             a.click();
             URL.revokeObjectURL(url);
             if (typeof window.showToast === "function") {
               window.showToast("Exported as " + format.toUpperCase(), "success");
             }
            } catch {
              if (typeof window.showToast === "function") {
                window.showToast("Export processing error.", "error");
              }
            }
         } else {
           if (typeof window.showToast === "function") {
             window.showToast("Export failed: " + (res && res.error ? res.error.message : "unknown"), "error");
           }
         }
       } else {
         clientSideExport(format);
       }
      } catch {
        if (typeof window.showToast === "function") {
          window.showToast("Export failed.", "error");
        }
      }
   }

function buildHeaderFooterHtml() {
      var parts = "";
      if (state.headerText) {
        parts += '<div style="text-align:center;font-size:10pt;color:#333;padding:4px;">' + escapeHtmlText(renderFieldText(state.headerText)) + "</div>";
      }
      if (state.footerText) {
        parts += '<div style="text-align:center;font-size:10pt;color:#333;padding:4px;">' + escapeHtmlText(renderFieldText(state.footerText)) + "</div>";
      }
      return parts;
    }

function clientSideExport(format) {
      if (!state.editor) return;
      var content = state.editor.element.innerHTML;
      var text = state.editor.element.innerText || "";
      var title = state.artifact ? state.artifact.title : "Document";

      switch (format) {
        case "html":
          downloadBlob(
            '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>' + escapeHtmlText(title) + '</title></head><body><main>' + buildHeaderFooterHtml() + sanitizeExportedHtml(content) + "</main></body></html>",
            "document.html",
            "text/html"
          );
          if (typeof window.showToast === "function") { window.showToast("Exported as HTML", "success"); }
          break;
        case "md":
          downloadBlob(exportToMarkdown({ blocks: [{ type: "paragraph", content: content }] }), "document.md", "text/markdown");
          if (typeof window.showToast === "function") { window.showToast("Exported as Markdown", "success"); }
          break;
        case "txt":
          downloadBlob(text, "document.txt", "text/plain");
          if (typeof window.showToast === "function") { window.showToast("Exported as Text", "success"); }
          break;
        case "pdf":
          // PDF export client-side: open print dialog with print-friendly styles
          printDocument();
          break;
        default:
          if (typeof window.showToast === "function") {
            window.showToast(format.toUpperCase() + " export is not available client-side.", "error");
          }
          break;
      }
    }

    function printDocument() {
      if (!state.editor) return;
      var content = sanitizeExportedHtml(state.editor.element.innerHTML);
      var title = state.artifact ? state.artifact.title : "Document";
      var win = openSafePrintWindow();
      if (!win) return;
      // Header/footer (including {PAGE}/{PAGES} page-number fields) render via
      // @page margin boxes, which give real per-page counters in Chromium.
      var marginBoxes = "";
      if (state.headerText) marginBoxes += "@top-center{content:" + cssContentFor(state.headerText) + ";font-size:10pt;color:#333}";
      if (state.footerText) marginBoxes += "@bottom-center{content:" + cssContentFor(state.footerText) + ";font-size:10pt;color:#333}";
      win.document.write("<!DOCTYPE html><html><head><meta charset='utf-8'><title>" + escapeHtmlText(title) + "</title>");
      // Page-break markers are class-based (preparePageBreaks strips their
      // inline style), and this popup document does not load the app CSS, so
      // the break has to be restated here or every inserted break collapses
      // into an empty div and the printed/PDF document runs on.
      win.document.write("<style>@page{margin:2cm" + (marginBoxes ? ";" + marginBoxes : "") + "}body{font-family:serif;line-height:1.6;color:#000}h1,h2,h3{page-break-after:avoid}pre,blockquote{page-break-inside:avoid}.plexiscribe-page-break{break-before:page;page-break-before:always;height:0;margin:0;border:0}</style>");
      win.document.write("</head><body><main>" + content + "</main></body></html>");
      win.document.close();
      win.focus();
      win.print();
    }

    // ---- Collaboration (WebSocket) ----

  function renderFromModel() {
    if (!state.editor || !state.otClient) return;
    var caret = captureCaret();
    state.editor.setContent({ blocks: state.otClient.doc.blocks });
    restoreCaret(caret);
    updateWordCount();
    updateStatusBar();
  }

  function captureCaret() {
    if (!state.editor || !state.editor.element) return null;
    var sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    var node = sel.anchorNode;
    if (!node || !state.editor.element.contains(node)) return null;
    var blockNode = node.nodeType === 1 ? node : node.parentElement;
    while (blockNode && blockNode !== state.editor.element) {
      if (blockNode.getAttribute && blockNode.getAttribute("data-block-id")) break;
      blockNode = blockNode.parentElement;
    }
    return {
      blockId: blockNode && blockNode.getAttribute ? blockNode.getAttribute("data-block-id") : null,
      offset: sel.anchorOffset,
    };
  }

  function restoreCaret(caret) {
    if (!caret || !caret.blockId || !state.editor || !state.editor.element) return;
    var blockEl = null;
    var candidates = state.editor.element.querySelectorAll("[data-block-id]");
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].getAttribute("data-block-id") === caret.blockId) {
        blockEl = candidates[i];
        break;
      }
    }
    if (!blockEl) return;
    var textNode = blockEl.firstChild;
    if (!textNode || textNode.nodeType !== 3) {
      textNode = document.createTextNode("");
      blockEl.appendChild(textNode);
    }
    var offset = Math.min(caret.offset || 0, (textNode.textContent || "").length);
    var range = document.createRange();
    var sel = window.getSelection();
    range.setStart(textNode, offset);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // Apply a remote op (or a replayed one) to the OT model. Handles the legacy
  // full-document ``replace_all`` shape (``fullContent`` serialized string)
  // by parsing it into blocks first.
  async function applyRemoteOpAsync(op, seq) {
    ensureOtClient();
    if (op.op_type === "replace_all" && op.blocks == null && typeof op.fullContent === "string") {
      var loaded = await loadFromPlexiscribe(op.fullContent);
      if (loaded && loaded.doc) {
        state.otClient.receiveRemote(
          { op_type: "replace_all", blocks: normalizeBlocks(loaded.doc.blocks), client_id: op.client_id },
          seq
        );
      }
    } else {
      state.otClient.receiveRemote(op, seq);
    }
  }

  // Gateway-shaped handler (opcode 62): (artifactId, actorId, op, seq). The
  // ``seq`` is the server-assigned op order; our own ops echo back with the
  // same ``client_id`` and are treated as acknowledgements.
  function handleRemoteOp(artifactId, actorId, op, seq) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    if (!op || typeof op.op_type !== "string") return;
    if (seq != null) {
      var n = Number(seq);
      if (Number.isFinite(n) && n > state.lastAppliedSeq) state.lastAppliedSeq = n;
    }
    applyRemoteOpAsync(op, seq).then(function () {
      renderFromModel();
      state.dirty = true;
    });
  }

  // Gateway-shaped handler (opcode 63): (artifactId, snapshot, ops). The
  // snapshot is the artifact payload dict (``{ document: "<serialized doc>"
  // }``); ``ops`` are the persisted ops a late joiner must replay, in ``seq``
  // order.
  function handleRemoteSync(artifactId, snapshot, ops) {
    if (state.closed) return;
    if (String(artifactId) !== String(state.artifactId)) return;
    ensureOtClient();
    var docString = snapshot && (snapshot.document || (snapshot.payload && snapshot.payload.document));
    var applySync = async function () {
      await applyReplayOps(ops);
      renderFromModel();
    };
    // Record the snapshot's own op sequence so a later reload resumes replay
    // from this exact position instead of re-applying the whole op log.
    var snapSeq = snapshot && (snapshot.seq != null ? snapshot.seq : (snapshot.payload && snapshot.payload.seq));
    if (snapSeq != null) {
      var ns = Number(snapSeq);
      if (Number.isFinite(ns) && ns > state.lastAppliedSeq) state.lastAppliedSeq = ns;
    }
    if (docString) {
      loadFromPlexiscribe(docString).then(async function (loaded) {
        if (!state.editor || !loaded || !loaded.doc) return;
        state.otClient.replaceAll(normalizeBlocks(loaded.doc.blocks));
        await applySync();
      });
    } else {
      applySync();
    }
  }

  async function applyReplayOps(ops) {
    if (!state.otClient || !ops || !ops.length) return;
    var sorted = ops.slice().sort(function (a, b) {
      return (Number(a.seq) || 0) - (Number(b.seq) || 0);
    });
    for (var i = 0; i < sorted.length; i++) {
      var entry = sorted[i];
      var op = entry.op;
      if (!op || typeof op.op_type !== "string") continue;
      if (op.client_id == null && entry.actor_id != null) {
        op.client_id = String(entry.actor_id);
      }
      await applyRemoteOpAsync(op, entry.seq);
    }
  }

  // Restore a saved revision: replace the local model, broadcast an
  // authoritative ``replace_all`` so peers converge, and flush a snapshot.
  function restoreDocument(fullContent) {
    if (!state.editor) return;
    loadFromPlexiscribe(fullContent).then(function (loaded) {
      if (!loaded || !loaded.doc) return;
      ensureOtClient();
      state.otClient.replaceAll(normalizeBlocks(loaded.doc.blocks));
      renderFromModel();
      state.dirty = true;
      if (
        typeof window.WebSocketManager !== "undefined" &&
        typeof window.WebSocketManager.sendArtifactOp === "function"
      ) {
        window.WebSocketManager.sendArtifactOp(state.artifactId, "replace_all", {
          blocks: state.otClient.doc.blocks,
          actor_id: currentUserId(),
        });
      }
      persistSnapshot(true);
    });
  }

  // ---- Extracted-section wiring (W3-RFB refactor) -------------------------
  // __ctx is fully populated before any extracted factory runs; the
  // factories only close over it, so cross-section calls stay order-safe.
  var __ctx = {};
  Object.assign(__ctx, {
    MODAL_ID,
    SNAPSHOT_INTERVAL_MS,
    PHOSPHOR_ICON,
    state,
    $,
    escapeHtmlText,
    currentUserId,
    currentUserName,
    onEditorChange,
    ensureOtClient,
    emitGranularOps,
    observeEditorMutations,
    onEditorKeydown,
    updateWordCount,
    pushUndoSnapshot,
    closePlexiscribe,
    restoreDocument,
    printDocument,
  });

  Object.assign(__ctx, createFindReplace(__ctx));
  Object.assign(__ctx, createPersistUi(__ctx));
  Object.assign(__ctx, createModalUi(__ctx));
  Object.assign(__ctx, createHistoryUi(__ctx));
  Object.assign(__ctx, createAnnotations(__ctx));
  Object.assign(__ctx, createHomeCommands(__ctx));
  Object.assign(__ctx, createNotesUi(__ctx));

  // Hoisted delegates so the rest of this module and its public API can
  // keep referencing extracted sections by their original names.
  function acceptAllChanges(...a) { return __ctx.acceptAllChanges(...a); }
  function addComment(...a) { return __ctx.addComment(...a); }
  function openChangeReview(...a) { return __ctx.openChangeReview(...a); }
  function applyPageSetup(...a) { return __ctx.applyPageSetup(...a); }
  function changeCase(...a) { return __ctx.changeCase(...a); }
  function changeZoom(...a) { return __ctx.changeZoom(...a); }
  function clearFormatting(...a) { return __ctx.clearFormatting(...a); }
  function closeFindReplace(...a) { return __ctx.closeFindReplace(...a); }
  function cssContentFor(...a) { return __ctx.cssContentFor(...a); }
  function ensureModal(...a) { return __ctx.ensureModal(...a); }
  var findBarEl = __ctx.findBarEl;
  var findBarVisible = __ctx.findBarVisible;
  function findReplace(...a) { return __ctx.findReplace(...a); }
  function formatPainter(...a) { return __ctx.formatPainter(...a); }
  function getHeaderFooter(...a) { return __ctx.getHeaderFooter(...a); }
  function insertNote(...a) { return __ctx.insertNote(...a); }
  function insertPageNumber(...a) { return __ctx.insertPageNumber(...a); }
  function insertPageBreak(...a) {
    var root = state.editor && state.editor.element;
    if (!root || state.readOnly) return false;
    preparePageBreaks(root);
    var added = insertPageBreakCommand(root);
    if (added) {
      state.dirty = true;
      updateStatusBar();
    }
    return added;
  }
  function loadCommentsFromPayload(...a) { return __ctx.loadCommentsFromPayload(...a); }
  function loadHeaderFooterFromPayload(...a) { return __ctx.loadHeaderFooterFromPayload(...a); }
  function navigateNotes(...a) { return __ctx.navigateNotes(...a); }
  function openFindReplace(...a) { return __ctx.openFindReplace(...a); }
  function openHistory(...a) { return __ctx.openHistory(...a); }
  function persistSnapshot(...a) { return __ctx.persistSnapshot(...a); }
  function rejectAllChanges(...a) { return __ctx.rejectAllChanges(...a); }
  function renderComments(...a) { return __ctx.renderComments(...a); }
  function renderFieldText(...a) { return __ctx.renderFieldText(...a); }
  function renderNotes(...a) { return __ctx.renderNotes(...a); }
  function setHeaderFooter(...a) { return __ctx.setHeaderFooter(...a); }
  function setLineSpacingCommand(...a) { return __ctx.setLineSpacingCommand(...a); }
  function setMargins(...a) { return __ctx.setMargins(...a); }
  function setOrientation(...a) { return __ctx.setOrientation(...a); }
  function setPageSize(...a) { return __ctx.setPageSize(...a); }
  function showNotes(...a) { return __ctx.showNotes(...a); }
  function showWordCount(...a) { return __ctx.showWordCount(...a); }
  function startSnapshotTimer(...a) { return __ctx.startSnapshotTimer(...a); }
  function toggleTrackChanges(...a) { return __ctx.toggleTrackChanges(...a); }
  function updateStatusBar(...a) { return __ctx.updateStatusBar(...a); }
  // ---- Init ----

  function init() {
    loadFonts();

    window.openPlexiscribe = openPlexiscribe;
    window.createPlexiscribe = createPlexiscribe;
    if (!window.PlexiscribeManager) window.PlexiscribeManager = PlexiscribeManager;

    document.addEventListener("click", function (e) {
      if (findBarVisible) {
        var target = e.target;
        if (findBarEl && findBarEl.parentNode && !findBarEl.contains(target)) {
          var findInput = $(MODAL_ID + "-find-input");
          if (findInput && findInput !== target) {
            var isEditor = target && target.closest && target.closest(".plexiscribe-editor");
            if (!isEditor) {
              // do not close on editor clicks
            }
          }
        }
      }
    });
  }

  return {
    init: init,
    open: openPlexiscribe,
    create: createPlexiscribe,
    close: closePlexiscribe,
    // Expose the active artifact id so the legacy collaboration module can
    // address its broadcast deltas to the gateway's ARTIFACT_OP fabric.
    getArtifactId: function () {
      return state.artifactId;
    },
    handleRemoteOp: handleRemoteOp,
    handleRemoteSync: handleRemoteSync,
    openHistory: openHistory,
    exportDocument: exportDocument,
    printDocument: printDocument,
    undo: undo,
    redo: redo,
    addComment: addComment,
    openChangeReview: openChangeReview,
    toggleTrackChanges: toggleTrackChanges,
    acceptAllChanges: acceptAllChanges,
    rejectAllChanges: rejectAllChanges,
    getHeaderFooter: getHeaderFooter,
    setHeaderFooter: setHeaderFooter,
    renderComments: renderComments,
    setPageSize: setPageSize,
    setOrientation: setOrientation,
    setMargins: setMargins,
    showWordCount: showWordCount,
    changeZoom: changeZoom,
    applyPageSetup: applyPageSetup,
    findReplace: findReplace,
    changeCase: changeCase,
    setLineSpacing: setLineSpacingCommand,
    clearFormatting: clearFormatting,
    formatPainter: formatPainter,
    insertPageNumber: insertPageNumber,
    insertPageBreak: insertPageBreak,
    getPageCount: function () { return state.pageCount || 1; },
    insertNote: insertNote,
    nextNote: function () { navigateNotes(1); },
    prevNote: function () { navigateNotes(-1); },
    showNotes: showNotes,
    renderNotes: renderNotes,
  };
})();

window.PlexiscribeManager = PlexiscribeManager;
