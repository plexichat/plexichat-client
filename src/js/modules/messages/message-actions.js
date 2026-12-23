/**
 * Message Actions Module
 * Context menus, text copies, reporting messages, and pinned messages.
 * Extracted from message-ui.js
 */

import { escapeHtml, escapeAttribute, escapeCssSelector, setSafeInnerHtml } from './message-sanitize.js';
import { inertDialogSiblings } from '../../ui/dialog-inert.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { stampCompactGroupLastRow } from './message-grouping.js';
import { buildMessageLink } from './message-link.js';
import { isDirectConversation } from '../../app/composer-access.js';

let convertModalRestoreInert = () => {};

function hideConvertModal() {
    convertModalRestoreInert();
    convertModalRestoreInert = () => {};
    // Route dismissal through the shared modal stack so focus returns to the
    // control that opened the dialog instead of dropping to <body>.
    closeModal("convert-to-edit-modal");
}

/**
 * Accessible name for the icon-only dismiss button of the Pinned Messages
 * modal. The `&times;` glyph carries no reliable accessible name, so without
 * a label assistive tech announces a bare "button". This helper is pure --
 * derived only from a constant, with no module-level mutable state -- so the
 * label cannot leak across account switches. The caller escapes it with
 * `escapeAttribute`.
 * @returns {string}
 */
function pinnedMessagesCloseLabel() {
    return 'Close pinned messages';
}

/**
 * Accessible name for the icon-only dismiss button of the Report Message
 * modal. The `&times;` glyph carries no reliable accessible name, so without
 * a label assistive tech announces a bare "button". This helper is pure --
 * derived only from a constant, with no module-level mutable state -- so the
 * label cannot leak across account switches. The caller escapes it with
 * `escapeAttribute`.
 * @returns {string}
 */
function reportMessageCloseLabel() {
    return 'Close report message dialog';
}

/**
 * Identity of the account that owns this tab's in-memory UI. Captured when an
 * awaited request starts and compared when it settles: a same-tab account
 * switch reuses this module (and the shared pinned modal), so a continuation
 * from the previous account must not paint into the new one. Returns '' when
 * no identity is known, so anonymous callers still settle normally.
 * @returns {string}
 */
function accountScope() {
    try {
        const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
        const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
        return id == null ? '' : String(id);
    } catch {
        return '';
    }
}

/**
 * A channel can accumulate an unbounded number of pinned messages, and the
 * modal used to turn every one of them into a row. Past a small threshold we
 * keep only the visible slice (plus a buffer) in the DOM, with two spacers
 * preserving the scroll height -- the same strategy MessageVirtualList uses
 * for the main message list. The modal's list is itself the scroll container
 * (`.pinned-messages-list` has `overflow-y: auto` and `max-height: 400px`).
 */
const PINNED_WINDOW_THRESHOLD = 40;
const PINNED_ROW_HEIGHT_ESTIMATE = 120;
const PINNED_SCROLL_BUFFER = 6;
const PINNED_FALLBACK_VIEWPORT_HEIGHT = 400; // matches the CSS max-height

/**
 * Pure window calculation for the pinned-message list. Kept free of DOM access
 * so perf tests can exercise it directly. Mirrors MessageVirtualList's math.
 */
function computePinnedWindow(totalCount, viewport = {}, options = {}) {
    const count = Math.max(0, Number(totalCount) || 0);
    const estimate = Math.max(1, Number(options.estimate) || PINNED_ROW_HEIGHT_ESTIMATE);
    const buffer = Math.max(0, Number(options.buffer) === 0
        ? 0
        : (Number(options.buffer) || PINNED_SCROLL_BUFFER));
    const fallback = Number(options.fallbackViewportHeight) || PINNED_FALLBACK_VIEWPORT_HEIGHT;
    const scrollTop = Math.max(0, Number(viewport.scrollTop) || 0);
    const clientHeight = Math.max(0, Number(viewport.clientHeight) || 0);
    const threshold = Number(options.threshold) > 0 ? Number(options.threshold) : PINNED_WINDOW_THRESHOLD;

    // Small modals keep every row and need no spacers, so the change is a
    // no-op for the common case (and existing pin UX/tests are untouched).
    if (count > 0 && count <= threshold) {
        return {
            startIndex: 0, endIndex: count, padTop: 0, padBottom: 0,
            renderCount: count, estimate, buffer,
        };
    }

    const viewportHeight = clientHeight > 0 ? clientHeight : fallback;
    let start = Math.floor(scrollTop / estimate) - buffer;
    let end = Math.ceil((scrollTop + viewportHeight) / estimate) + buffer;
    if (start < 0) start = 0;
    if (start > count) start = count;
    if (end > count) end = count;
    if (end < start) end = start;

    return {
        startIndex: start,
        endIndex: end,
        padTop: start * estimate,
        padBottom: (count - end) * estimate,
        renderCount: end - start,
        estimate,
        buffer,
    };
}

/**
 * Decide which permission-gated message actions the viewer may use.
 *
 * Mirrors what the backend actually enforces, so the menu never offers an
 * action that can only answer 403:
 * - replying/sending needs `messages.send`
 * - reacting needs `messages.add_reactions`
 * - deleting someone else's message needs `messages.manage` (authors always
 *   may delete their own)
 *
 * Server permission bits only apply to server channels. In a direct
 * conversation, or while the permission map for the server has not loaded,
 * hasPermission() cannot tell "denied" from "unknown", so non-destructive
 * actions fail open and the server stays the final authority. Deleting
 * another member's message is destructive: it is offered only on a loaded,
 * positive grant.
 *
 * Pure (facts in, verdicts out) so it can be unit-tested with scalars.
 *
 * @param {{
 *   isDirect?: boolean,
 *   permissionsKnown?: boolean,
 *   hasPermission?: (permission: string) => boolean,
 * }} [facts]
 * @returns {{ reply: boolean, react: boolean, deleteOthers: boolean }}
 */
function resolveMessageActionAccess(facts = {}) {
    const isDirect = facts.isDirect === true;
    const permissionsKnown = facts.permissionsKnown === true;
    const hasPermission = typeof facts.hasPermission === 'function'
        ? facts.hasPermission
        : () => false;
    const allowed = (permission) => {
        if (isDirect || !permissionsKnown) return true;
        return hasPermission(permission) === true;
    };
    return {
        reply: allowed('messages.send'),
        react: allowed('messages.add_reactions'),
        deleteOthers: !isDirect && permissionsKnown && hasPermission('messages.manage') === true,
    };
}

const MessageActions = {
    /**
     * Show message context menu with reply, react, copy, pin, edit, delete, report.
     */
    showMessageContextMenu(e, message) {
        e.preventDefault();
        // A keyboard-invoked context menu (Shift+F10 / the Menu key) reports
        // clientX/clientY as 0,0, which pinned the menu to the viewport corner
        // and opened the emoji picker there too. Fall back to the focused row's
        // own box so both open next to the message the user is on.
        let x = e.clientX;
        let y = e.clientY;
        if (!x && !y) {
            const row = (e.target && typeof e.target.closest === 'function' && e.target.closest('.message'))
                || e.currentTarget;
            const rect = row && typeof row.getBoundingClientRect === 'function' ? row.getBoundingClientRect() : null;
            if (rect) {
                x = rect.left + 16;
                y = rect.top + Math.min(rect.height, 20);
            }
        }
        const myId = AppState.currentUser?.id ?? AppState.currentUser?.user_id;
        const isOwn = myId != null && String(message.author_id) === String(myId);
        const isPinned = message.pinned;
        // Resolve the viewer's effective grants once for every permission-gated
        // row below. DMs have no server permission set; an unloaded map fails
        // open (see resolveMessageActionAccess).
        const serverId = message.server_id ?? AppState.currentServer?.id ?? null;
        const isDirect = !serverId || isDirectConversation(AppState.currentChannel?.channel_type);
        const permissionsKnown = !isDirect
            && Boolean(AppState.permissions)
            && Object.prototype.hasOwnProperty.call(AppState.permissions, serverId);
        const access = resolveMessageActionAccess({
            isDirect,
            permissionsKnown,
            hasPermission: (permission) => (typeof window.hasPermission === 'function'
                ? window.hasPermission(serverId, permission)
                : false),
        });
        const deleteItem = { label: "Delete", action: "delete", danger: true, icon: "trash", handler: () => { if (typeof window.deleteMessage === 'function') window.deleteMessage(message.id); } };
        const items = [
            ...(access.reply ? [{ label: "Reply", action: "reply", icon: "arrow-bend-up-left", handler: () => { if (typeof window.setReplyTo === 'function') window.setReplyTo(message); } }] : []),
            ...(access.react ? [{ label: "Add Reaction", action: "react", icon: "smiley", handler: () => {
                window.EmojiPicker?.show(x, y, (emoji) => {
                    if (typeof window.addReaction === 'function') window.addReaction(message.id, emoji);
                }, AppState.currentServer?.id);
            }}] : []),
            { label: "Copy Text", action: "copy", icon: "copy", handler: () => { window.copyToClipboard(message.content || "", "Copied to clipboard"); } },
            { label: "Copy Message ID", action: "copy-id", icon: "hash", handler: () => { window.copyToClipboard(String(message.id), "Message ID copied"); } },
            { label: "Copy Message Link", action: "copy-link", icon: "link", handler: () => {
                const url = buildMessageLink(message, {
                    serverId: message.server_id ?? AppState.currentServer?.id,
                    channelId: message.channel_id ?? AppState.currentChannel?.id,
                });
                if (!url) {
                    if (typeof window.showToast === "function") window.showToast("Unable to create message link", "error");
                    return;
                }
                window.copyToClipboard(url, "Message link copied");
            } },
            { separator: true },
            { label: isPinned ? "Unpin Message" : "Pin Message", action: "pin", icon: "push-pin", handler: () => isPinned ? (typeof window.unpinMessage === 'function' ? window.unpinMessage(message.id) : null) : (typeof window.pinMessage === 'function' ? window.pinMessage(message.id) : null) },
        ];

        // Append feature extension items (Bookmark / Forward / Report) wired by
        // PlexiFeatures when it observes an existing context menu function.
        if (typeof window._plexiFeatureContextMenuItems === 'function') {
            const featureItems = window._plexiFeatureContextMenuItems(message) || [];
            if (featureItems.length > 0) items.push(...featureItems);
        }

        if (!isOwn) {
            items.push({ separator: true });
            items.push({ label: "Report Message", action: "report-message", danger: true, icon: "flag", handler: () => this.showReportMessageModal(message) });
            if (message.attachments && message.attachments.length > 0) {
                items.push({ label: "Report Attachment", action: "report-attachment", danger: true, icon: "flag", handler: () => this.showReportContentModal(message) });
            }
        }

        const textLikeExts = ["txt", "md", "json", "py", "js", "ts", "go", "rs", "sql", "yaml", "yml", "html", "css", "csv"];
        const EDIT_SIZE_LIMIT = 256 * 1024;

        const resolveAttachmentId = (att) => {
            const url = att.url || att.attachment_url || "";
            const match = String(url).match(/\/media\/attachments\/([^/?#]+)/);
            if (match) return match[1];
            if (att.id) return att.id;
            return "";
        };

        const allAttachments = message.attachments || [];
        if (allAttachments.length > 0) {
            const firstAtt = allAttachments[0];
            const firstId = resolveAttachmentId(firstAtt);
            const firstExt = String(firstAtt.filename || "").split(".").pop().toLowerCase();
            const looksTextLike = textLikeExts.includes(firstExt) && (firstAtt.size === undefined || firstAtt.size === null || firstAtt.size <= EDIT_SIZE_LIMIT);
            const alreadyArtifact = message.message_type === "artifact" || (message.metadata && message.metadata.artifact_id);

            items.push({ separator: true });
            items.push({ label: "Convert to artifact", action: "convert-artifact", icon: "cube", handler: () => this.convertAttachmentToArtifact(message, firstAtt, firstId) });
            if (looksTextLike && !alreadyArtifact) {
                items.push({ label: "Edit as text artifact", action: "edit-text-artifact", icon: "pencil-simple", handler: () => this.startEditAsTextArtifact(message, firstAtt, firstId) });
            }
        }

        if (isOwn) {
            items.push({ separator: true });
            // Editing is author-only (the backend rejects it for everyone
            // else), while deletion is also open to the conversation
            // OWNER/ADMIN and to server moderators holding messages.manage.
            items.push({ label: "Edit", action: "edit", icon: "pencil-simple", handler: () => { if (typeof window.startEditMessage === 'function') window.startEditMessage(message); } });
            items.push(deleteItem);
        } else if (access.deleteOthers) {
            items.push({ separator: true });
            items.push(deleteItem);
        }

        if (typeof window.ContextMenu !== 'undefined') {
            // `x`/`y` fall back to the focused row for keyboard invocations,
            // where clientX/clientY are 0,0 (see above).
            window.ContextMenu.show(x, y, items);
        }
    },

    /** Show pinned messages modal */
    async showPinnedMessages() {
        if (!AppState.currentChannel) { if (typeof showToast === 'function') window.showToast("Select a channel first", "error"); return; }
        const channelId = AppState.currentChannel.id;
        // Monotonic token for the newest pinned request. A channel switch (or
        // an account switch that reopens the modal) can leave several of these
        // GETs in flight; only the newest may paint. This is a local request
        // number, not cached user data, so it stays clean across accounts.
        const generation = (this._pinnedLoadGeneration = (this._pinnedLoadGeneration || 0) + 1);
        // The modal and this module survive a same-tab account switch, and the
        // new account can be on the SAME channel id, so capture the account
        // too: the channel check below alone would let the previous account's
        // private pinned bodies paint into the new account's modal.
        const accountId = accountScope();
        const result = await window.PlexiAPI?.getPinnedMessages(channelId);
        // A late response for a channel the user has already left must not
        // (re)open the shared pinned modal with stale rows. Require both the
        // still-active channel and the newest request before painting.
        if (generation !== this._pinnedLoadGeneration || channelId !== AppState.currentChannel?.id) return;
        // A response that belongs to the previous account is dropped even when
        // the channel id still matches.
        if (accountId !== accountScope()) return;
        if (result?.error) {
            // A failed fetch is not "no pins": a toast vanishes and leaves the
            // user with nothing to act on. Paint an announced, retryable panel
            // in the shared modal; keep the toast for parity with other lists.
            this.showPinnedLoadError();
            if (typeof showToast === 'function') window.showToast("Failed to load pinned messages: " + result.error.message, "error");
            return;
        }
        this.showPinnedMessagesModal(Array.isArray(result) ? result : []);
    },

    showPinnedMessagesModal(messages) {
        const modal = this._getPinnedModal();
        const list = modal.querySelector("#pinned-messages-list");
        const all = Array.isArray(messages) ? messages : [];
        // CHANNEL_PINS_UPDATE (including replayed/duplicate frames) and a
        // second click on the pinned button both re-fetch and land here with
        // the same rows. The mounted strip is a pure function of the fields
        // below, so skip tearing it down when nothing the rows show changed.
        // JSON-encode every field (never a delimiter join, so a crafted
        // author/content cannot collide with a different strip), include the
        // already-formatted timestamp so a relative label cannot go stale, and
        // keep the key on the list so a rebuilt modal cannot reuse it. An
        // external clear (childElementCount === 0) forces a rebuild; delegated
        // listeners are installed once by _setupPinnedDelegation and are not
        // re-bound on a skipped pass.
        const signature = JSON.stringify([
            String(typeof AppState !== 'undefined' ? (AppState.currentChannel?.id ?? "") : ""),
            all.map(msg => [
                String(msg?.id ?? ""),
                String(msg?.author_username ?? ""),
                String(msg?.content ?? ""),
                String(formatTimestamp(msg?.created_at)),
            ]),
        ]);
        if (list._pinnedRenderKey !== signature || list.childElementCount === 0) {
            if (all.length === 0) {
                // The empty modal is a full stop: a bare sentence in a plain
                // region is never announced and never says how a message gets
                // pinned. Announce the state politely and name the path that
                // fills it (pinning happens in the message context menu, so
                // there is no action to offer from inside this dialog).
                setSafeInnerHtml(list, '<div class="empty-state pinned-list-empty" role="status" aria-live="polite" aria-atomic="true"><p>No pinned messages in this channel.</p><p class="pinned-list-empty-hint">Pin a message from its context menu to keep it here.</p></div>');
                delete list._pinned;
            } else {
                this._renderPinnedWindow(list, all, modal);
            }
            list._pinnedRenderKey = signature;
        }
        this._setupPinnedDelegation(list, modal);
        openModal("pinned-messages-modal");
    },

    /** Lazily build the shared pinned modal for both success and error paint. */
    _getPinnedModal() {
        let modal = document.getElementById("pinned-messages-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "pinned-messages-modal";
            modal.className = "modal hidden";
            modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header modal-header-has-close"><h2>Pinned Messages</h2><button class="close-btn" data-close aria-label="${escapeAttribute(pinnedMessagesCloseLabel())}" title="${escapeAttribute(pinnedMessagesCloseLabel())}">&times;</button></div><div class="pinned-messages-list" id="pinned-messages-list" tabindex="0" role="region" aria-label="Pinned messages"></div></div>`;
            document.body.appendChild(modal);
            modal.querySelector(".modal-overlay").addEventListener("click", () => closeModal("pinned-messages-modal"));
            modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => closeModal("pinned-messages-modal")));
        }
        return modal;
    },

    /** A failed pinned fetch gets an announced panel with a working retry. */
    showPinnedLoadError() {
        const modal = this._getPinnedModal();
        const list = modal.querySelector("#pinned-messages-list");
        // Drop cached success signatures so the next successful load cannot be
        // mistaken for an unchanged strip and skip its rebuild.
        delete list._pinnedRenderKey;
        delete list._pinned;
        setSafeInnerHtml(list, '<div class="empty-state pinned-list-error" role="alert"><p>Could not load pinned messages.</p><button type="button" class="btn btn-secondary pinned-list-retry" aria-label="Retry loading pinned messages">Retry</button></div>');
        list.querySelector('.pinned-list-retry')?.addEventListener('click', () => { void this.showPinnedMessages(); });
        this._setupPinnedDelegation(list, modal);
        openModal("pinned-messages-modal");
    },

    /** Build the markup for one pinned-message row (escaping unchanged). */
    createPinnedRow(msg) {
        const row = document.createElement("div");
        row.className = "pinned-message";
        row.dataset.messageId = String(msg?.id ?? "");
        setSafeInnerHtml(row, `<div class="pinned-message-header"><span class="pinned-author">${escapeHtml(msg?.author_username || "Unknown")}</span><span class="pinned-time">${escapeHtml(formatTimestamp(msg?.created_at))}</span></div><div class="pinned-content">${escapeHtml(msg?.content || "")}</div><div class="pinned-actions"><button class="btn btn-small btn-secondary jump-btn">Jump to Message</button><button class="btn btn-small btn-secondary unpin-btn">Unpin</button></div>`);
        return row;
    },

    _makePinnedSpacer(position, height, estimate) {
        const spacer = document.createElement("div");
        spacer.className = `pinned-spacer pinned-spacer-${position}`;
        spacer.setAttribute("aria-hidden", "true");
        spacer.style.height = `${Math.max(0, height)}px`;
        spacer.style.pointerEvents = "none";
        spacer.dataset.pinnedSpacer = position;
        spacer.dataset.estimate = String(estimate);
        return spacer;
    },

    /** Render only the visible slice of `messages` into the modal list. */
    _renderPinnedWindow(list, messages, modal) {
        const priorScroll = (list && Number(list.scrollTop)) || 0;
        const window = computePinnedWindow(messages.length, {
            scrollTop: list.scrollTop,
            clientHeight: list.clientHeight,
        });
        const fragment = document.createDocumentFragment();
        const smallList = messages.length <= PINNED_WINDOW_THRESHOLD;
        if (!smallList) {
            fragment.appendChild(this._makePinnedSpacer("top", window.padTop, window.estimate));
        }
        for (let i = window.startIndex; i < window.endIndex; i += 1) {
            fragment.appendChild(this.createPinnedRow(messages[i]));
        }
        if (!smallList) {
            fragment.appendChild(this._makePinnedSpacer("bottom", window.padBottom, window.estimate));
        }

        setSafeInnerHtml(list, "");
        list.appendChild(fragment);
        list.scrollTop = priorScroll;

        list._pinned = {
            messages,
            modal,
            window,
        };
        return Object.assign({}, window, { scrollRestored: priorScroll });
    },

    /** Swap the slice when scrolling crosses a window boundary. */
    updatePinnedWindow(list) {
        const context = list && list._pinned;
        if (!context || !list.isConnected) return { changed: false };
        const next = computePinnedWindow(context.messages.length, {
            scrollTop: list.scrollTop,
            clientHeight: list.clientHeight,
        });
        const prev = context.window;
        if (prev && prev.startIndex === next.startIndex && prev.endIndex === next.endIndex) {
            return { changed: false, window: next };
        }
        return Object.assign({ changed: true },
            this._renderPinnedWindow(list, context.messages, context.modal));
    },

    /** One delegated listener serves every row, so swaps need no re-binding. */
    _setupPinnedDelegation(list, modal) {
        if (!list || list._pinnedDelegationSetup) return;
        list._pinnedDelegationSetup = true;

        // Scroll bursts fire far faster than paint. Each updatePinnedWindow
        // reads layout (list.scrollTop / list.clientHeight) and can replace
        // the whole row slice, so coalesce into one run per animation frame.
        let scrollFrame = 0;
        const scheduleFrame = (typeof globalThis.requestAnimationFrame === 'function')
            ? globalThis.requestAnimationFrame.bind(globalThis)
            : (cb) => setTimeout(cb, 0);
        list.addEventListener("scroll", () => {
            if (scrollFrame) return;
            scrollFrame = scheduleFrame(() => {
                scrollFrame = 0;
                this.updatePinnedWindow(list);
            });
        }, { passive: true });

        list.addEventListener("click", (event) => {
            const row = event.target && typeof event.target.closest === "function"
                ? event.target.closest(".pinned-message")
                : null;
            if (!row || !list.contains(row)) return;
            const id = row.dataset.messageId;

            if (event.target.closest(".jump-btn")) {
                closeModal("pinned-messages-modal");
                if (typeof window.scrollToMessage === "function") window.scrollToMessage(id);
                return;
            }
            if (event.target.closest(".unpin-btn")) {
                const context = list._pinned;
                if (!context) return;
                const messages = context.messages;
                if (messages.findIndex(m => String(m?.id) === String(id)) < 0) return;
                if (typeof window.unpinMessage !== "function") return;
                // Confirm-first: the row used to be spliced out before the
                // DELETE settled (and its rejection swallowed), so a failed
                // unpin dropped the pin from this list while the server --
                // and the main message list's `pinned` flag -- still had it,
                // and the stale render signature then suppressed the rebuild
                // on reopen. Now nothing is removed until unpinMessage
                // resolves a non-false outcome; MessageState resolves false
                // on an API {error} (legacy stubs resolving undefined still
                // count as success), and a throw/rejection is a failure too.
                if (!list._pinnedUnpinning) list._pinnedUnpinning = new Set();
                if (list._pinnedUnpinning.has(id)) return;
                list._pinnedUnpinning.add(id);
                const btn = event.target.closest(".unpin-btn");
                if (btn) btn.disabled = true;
                void (async () => {
                    let ok;
                    try {
                        ok = await window.unpinMessage(id);
                    } catch {
                        ok = false;
                    } finally {
                        list._pinnedUnpinning.delete(id);
                    }
                    if (ok === false) {
                        if (btn) btn.disabled = false;
                        return;
                    }
                    // A refetch/channel switch during the request may have
                    // replaced the backing array; that fresher paint already
                    // reflects server state, so never splice the stale one.
                    const current = list._pinned;
                    if (!current || current.messages !== messages) return;
                    const at = current.messages.findIndex(m => String(m?.id) === String(id));
                    if (at < 0) return;
                    current.messages.splice(at, 1);
                    // The cached signature still describes the pre-unpin
                    // strip; drop it so the next paint rebuilds from the
                    // fetched rows instead of skipping on a stale match.
                    delete list._pinnedRenderKey;
                    if (current.messages.length === 0) {
                        setSafeInnerHtml(list, '<div class="empty-state"><p>No pinned messages in this channel.</p></div>');
                        delete list._pinned;
                    } else {
                        this._renderPinnedWindow(list, current.messages, current.modal);
                    }
                })();
            }
        });
    },

    /** Show report message modal */
    showReportMessageModal(message) {
        let modal = document.getElementById("report-message-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "report-message-modal";
            modal.className = "modal hidden";
            modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-content-has-body"><div class="modal-header modal-header-has-close"><h2>Report Message</h2><button class="close-btn" data-close aria-label="${escapeAttribute(reportMessageCloseLabel())}" title="${escapeAttribute(reportMessageCloseLabel())}">&times;</button></div><div class="modal-body"><p style="color:var(--text-muted);margin-bottom:16px;">Report this message for violating community guidelines.</p><div class="report-message-preview"><div class="report-preview-author"></div><div class="report-preview-content" role="region" aria-label="Reported message preview" tabindex="0"></div></div><div class="form-group"><label for="report-msg-category">Category</label><select id="report-msg-category" class="form-input"><option value="" disabled selected>Select a category…</option><option value="harassment">Harassment</option><option value="hate_speech">Hate Speech</option><option value="threats">Threats</option><option value="spam">Spam</option><option value="inappropriate">Inappropriate</option><option value="illegal">Illegal</option><option value="impersonation">Impersonation</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-msg-reason">Reason</label><input type="text" id="report-msg-reason" class="form-input" maxlength="500"></div><div class="form-group"><label for="report-msg-details">Additional Details</label><textarea id="report-msg-details" class="form-input" rows="3"></textarea></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-msg-report-btn">Submit Report</button></div></div>`;
            document.body.appendChild(modal);
            // Route every dismissal through the shared stack so it owns the
            // Tab trap, Escape and focus restoration (like the other dialogs
            // in this module).
            modal.querySelector(".modal-overlay").addEventListener("click", () => closeModal("report-message-modal"));
            modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => closeModal("report-message-modal")));
        }
        modal.querySelector(".report-preview-author").textContent = message.author_username || `User ${String(message.author_id).slice(-4)}`;
        modal.querySelector(".report-preview-content").textContent = message.content ? (message.content.length > 200 ? message.content.slice(0, 200) + "..." : message.content) : "(No text content)";
        modal.dataset.messageId = message.id;
        modal.dataset.channelId = AppState.currentChannel?.id || "";
        modal.dataset.serverId = AppState.currentServer?.id || "";
        modal.dataset.authorId = message.author_id;
        // Start with no category chosen on every open. The select used to
        // keep whatever category was chosen for the last reported message,
        // and its first option (Harassment) was the silent default, so a
        // report could be filed under an accusation the user never picked.
        const categoryEl = modal.querySelector("#report-msg-category");
        categoryEl.value = "";
        categoryEl.removeAttribute("aria-invalid");
        document.getElementById("submit-msg-report-btn").onclick = () => this.submitMessageReport(modal);
        // Join the shared modal stack: it moves focus into the dialog, traps
        // Tab, owns Escape for the topmost layer and restores the opener on
        // close. Toggling `.hidden` directly left all of that to chance.
        openModal("report-message-modal");
        // The "Report Message" context-menu action opens this dialog appended
        // to document.body, far from the message row that triggered it. Focus
        // used to stay on the trigger, so keyboard users had to Tab through the
        // whole app behind the overlay to reach the form or its dismiss
        // controls. Land focus on the first real control as soon as it opens.
        modal.querySelector("#report-msg-category")?.focus?.();
    },

    async submitMessageReport(modal) {
        const mid = modal.dataset.messageId, cid = modal.dataset.channelId, sid = modal.dataset.serverId || null;
        const catEl = document.getElementById("report-msg-category"), cat = catEl.value, reason = document.getElementById("report-msg-reason").value.trim(), det = document.getElementById("report-msg-details").value.trim();
        if (!reason) { if (typeof showToast === 'function') window.showToast("Please provide a reason", "error"); return; }
        if (!cat) { catEl.setAttribute("aria-invalid", "true"); catEl.focus(); if (typeof showToast === 'function') window.showToast("Please select a category", "error"); return; }
        catEl.removeAttribute("aria-invalid");
        const btn = document.getElementById("submit-msg-report-btn"); btn.disabled = true; btn.textContent = "Submitting...";
        try {
            const r = await window.PlexiAPI?.reportMessage(mid, cid, reason, cat, det || null, sid);
            if (r?.error) { if (typeof showToast === 'function') window.showToast("Failed: " + r.error.message, "error"); }
            else { if (typeof showToast === 'function') window.showToast("Report submitted.", "success"); closeModal("report-message-modal"); }
        } catch { if (typeof showToast === 'function') window.showToast("Failed", "error"); }
        finally { btn.disabled = false; btn.textContent = "Submit Report"; }
    },

    /** Resolve a numeric attachment id from an attachment object. */
    resolveAttachmentId(att) {
        const url = att.url || att.attachment_url || "";
        const match = String(url).match(/\/media\/attachments\/([^/?#]+)/);
        if (match) return match[1];
        if (att.id) return att.id;
        return "";
    },

    /** Build the scope payload from current AppState. */
    resolveArtifactScope() {
        const scope = {};
        const channel = window.AppState?.currentChannel;
        const server = window.AppState?.currentServer;
        const serverId = server?.id || channel?.server_id;
        const channelType = channel?.channel_type;
        const isDM =
            channelType === "dm" ||
            channelType === "group_dm" ||
            channelType === "notes" ||
            !serverId ||
            String(serverId) === "0";
        if (isDM && channel) {
            scope.conversation_id = channel.id;
        } else {
            if (serverId) scope.server_id = serverId;
            if (channel) scope.channel_id = channel.id;
        }
        return scope;
    },

    /**
     * Update the message object in AppState and re-render just that message
     * element in place as an artifact card.
     */
    applyConvertedMessage(message, artifact) {
        const channelId = message.channel_id || window.AppState?.currentChannel?.id;
        const list = window.AppState?.messages && channelId ? window.AppState.messages[channelId] : null;
        let stored = message;
        if (Array.isArray(list)) {
            const idx = list.findIndex((m) => String(m.id) === String(message.id));
            if (idx >= 0) {
                const updated = Object.assign({}, list[idx], {
                    message_type: "artifact",
                    artifact_type: artifact.artifact_type || "upload",
                    artifact_title: artifact.title || message.artifact_title || (message.content || "").replace(/^(?:\uD83D[\uDCCC\uDCCE]\s*)*/, "") || "Artifact",
                    artifact_id: artifact.id,
                    metadata: Object.assign({}, list[idx].metadata, { artifact_id: artifact.id }),
                });
                list[idx] = updated;
                stored = updated;
            }
        }
        this.rerenderMessageElement(stored, channelId);
        return stored;
    },

    /** Re-render a single message element in place using the renderer. */
    rerenderMessageElement(message, channelId) {
        // Use the canonical selector escaper instead of an ad-hoc CSS.escape
        // check with a raw fallback. In environments without window.CSS.escape
        // the old fallback interpolated message.id verbatim, so a quote/bracket
        // in a gateway-supplied id could widen the selector and replace an
        // unrelated message row (or throw and abort the conversion flow).
        const safeId = escapeCssSelector(String(message?.id ?? ''));
        const el = document.querySelector(`.message[data-message-id="${safeId}"]`);
        if (!el || !window.MessageRenderer) return;
        const messages = (channelId && window.AppState?.messages?.[channelId]) || [message];
        const index = messages.findIndex((m) => String(m.id) === String(message.id));
        const newEl = window.MessageRenderer.createMessageElement(message, messages, index >= 0 ? index : messages.length - 1, { setupMessageEventHandlers: window.setupMessageEventHandlers });
        el.replaceWith(newEl);
        stampCompactGroupLastRow(newEl);
    },

    /** Refresh the artifacts pane if it is currently open. */
    refreshArtifactsPane() {
        if (typeof window.ArtifactsPane !== "undefined" && typeof window.ArtifactsPane.refresh === "function") {
            if (window.ArtifactsPane.isOpen && window.ArtifactsPane.isOpen()) {
                window.ArtifactsPane.refresh();
            }
        }
    },

    /**
     * Convert an attachment into an artifact and re-render the message.
     */
    async convertAttachmentToArtifact(message, attachment, attachmentId) {
        if (!attachmentId) {
            if (typeof window.showToast === "function") window.showToast("Could not resolve attachment id", "error");
            return;
        }
        const scope = this.resolveArtifactScope();
        const body = Object.assign({}, scope, {
            attachment_id: attachmentId,
            title: attachment.filename || (message.content || "").replace(/^📎\s*/, "") || "Artifact",
        });
        const btn = window.document.activeElement;
        if (btn && btn.classList) btn.classList.add("disabled");
        try {
            const result = await window.PlexiAPI?.convertUpload(body);
            if (result && result.error) {
                if (typeof window.showToast === "function") window.showToast("Convert failed: " + (result.error.message || "error"), "error");
                this.refreshArtifactsPane();
                return;
            }
            if (!result || !result.id) {
                if (typeof window.showToast === "function") window.showToast("Convert failed: unexpected response", "error");
                this.refreshArtifactsPane();
                return;
            }
            const artifact = Object.assign({}, result, {
                artifact_type: result.artifact_type || "upload",
            });
            this.applyConvertedMessage(message, artifact);
            this.refreshArtifactsPane();
            if (typeof window.showToast === "function") window.showToast("Converted to artifact", "success");
        } catch (err) {
            if (typeof window.showToast === "function") window.showToast("Convert failed" + (err && err.message ? ": " + err.message : ""), "error");
        } finally {
            if (btn && btn.classList) btn.classList.remove("disabled");
        }
    },

    /**
     * Edit a text-like attachment as a text artifact. If the message is not yet
     * an artifact, ask for permission via a modal before converting.
     */
    startEditAsTextArtifact(message, attachment, attachmentId) {
        const alreadyArtifact = message.message_type === "artifact" || (message.metadata && message.metadata.artifact_id);
        if (alreadyArtifact) {
            const artifactId = message.metadata?.artifact_id || message.artifact_id;
            this.openEditorForArtifactOrAttachment(artifactId, message, attachmentId);
            return;
        }
        this.showConvertToEditModal(message, attachment, attachmentId);
    },

    /** Show the "convert to edit" permission modal. */
    showConvertToEditModal(message, attachment, attachmentId) {
        let modal = document.getElementById("convert-to-edit-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "convert-to-edit-modal";
            modal.className = "modal hidden";
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="convert-to-artifact-title">
                    <div class="modal-header modal-header-has-close">
                        <h2 id="convert-to-artifact-title">Convert to artifact</h2>
                        <button class="icon-btn" data-close aria-label="Close"><i class="ph ph-x"></i></button>
                    </div>
                    <div class="modal-body">
                        <p class="convert-to-edit-message">This file isn't an artifact yet. Convert it to an artifact to edit?</p>
                        <div class="convert-to-edit-filename" id="convert-to-edit-filename"></div>
                    </div>
                    <div class="modal-actions">
                        <button class="btn btn-secondary" data-close>Cancel</button>
                        <button class="btn btn-primary" id="convert-and-edit-btn">Convert &amp; Edit</button>
                    </div>
                </div>`;
            document.body.appendChild(modal);
            modal.querySelector(".modal-overlay").addEventListener("click", () => hideConvertModal());
            modal.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => hideConvertModal()));
        }
        const nameEl = modal.querySelector("#convert-to-edit-filename");
        if (nameEl) nameEl.textContent = attachment.filename || "";
        modal.dataset.messageId = message.id;
        modal.dataset.attachmentId = attachmentId || "";
        modal.dataset.attachmentFilename = attachment.filename || "";
        const btn = modal.querySelector("#convert-and-edit-btn");
        btn.onclick = () => {
            hideConvertModal();
            this.convertAndEdit(message, attachment, attachmentId);
        };
        // Route through the shared modal stack: it moves focus into the named
        // dialog, traps Tab and restores focus to the opener on dismissal.
        openModal("convert-to-edit-modal");
        convertModalRestoreInert = inertDialogSiblings(modal);
    },

    /** Convert the attachment, then open the editor (or fall back to detail). */
    async convertAndEdit(message, attachment, attachmentId) {
        if (!attachmentId) {
            if (typeof window.showToast === "function") window.showToast("Could not resolve attachment id", "error");
            return;
        }
        const scope = this.resolveArtifactScope();
        const body = Object.assign({}, scope, {
            attachment_id: attachmentId,
            title: attachment.filename || (message.content || "").replace(/^📎\s*/, "") || "Artifact",
        });
        try {
            const result = await window.PlexiAPI?.convertUpload(body);
            if (result && result.error) {
                if (typeof window.showToast === "function") window.showToast("Convert failed: " + (result.error.message || "error"), "error");
                return;
            }
            if (!result || !result.id) {
                if (typeof window.showToast === "function") window.showToast("Convert failed: unexpected response", "error");
                return;
            }
            const artifact = Object.assign({}, result, { artifact_type: result.artifact_type || "upload" });
            const updated = this.applyConvertedMessage(message, artifact);
            this.refreshArtifactsPane();
            if (typeof window.showToast === "function") window.showToast("Converted to artifact", "success");
            this.openEditorForArtifactOrAttachment(result.id, updated, attachmentId);
        } catch {
            if (typeof window.showToast === "function") window.showToast("Convert failed", "error");
        }
    },

    /**
     * Open the artifact editor if G13 is wired up, otherwise fall back to the
     * artifact detail modal. The convert flow itself has already succeeded.
     */
    openEditorForArtifactOrAttachment(artifactId, message, attachmentId) {
        if (typeof window.openArtifactEditorForAttachment === "function") {
            window.openArtifactEditorForAttachment(artifactId, message, attachmentId);
            return;
        }
        if (typeof window.openArtifactEditor === "function") {
            window.openArtifactEditor(artifactId);
            return;
        }
        if (typeof window.PlexiAPI !== "undefined" && typeof window.PlexiAPI.getArtifact === "function") {
            window.PlexiAPI.getArtifact(artifactId).then((artifact) => {
                if (artifact && !artifact.error && typeof window.ArtifactsPane !== "undefined") {
                    window.ArtifactsPane.openDetail?.(artifact) || window.ArtifactsPane.refresh?.();
                }
            });
        }
    },

    /** Show report content modal (for attachments) */
    showReportContentModal(message, preselectedAttachmentIndex = null) {
        // Simplified - delegates to existing UI in message-ui.js
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showReportContentModal === 'function') {
            window.MessageUI.showReportContentModal(message, preselectedAttachmentIndex);
        }
    },

    /** Show readers list modal */
    showReadersList(message) {
        if (!message || !message.read_by || message.read_by.length === 0) return;
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showReadersList === 'function') {
            window.MessageUI.showReadersList(message);
        }
    },

    /** Show search modal */
    showSearchModal() {
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showSearchModal === 'function') {
            window.MessageUI.showSearchModal();
        }
    }
};

// Attach to window
window.MessageActions = MessageActions;
window.showMessageContextMenu = (e, msg) => MessageActions.showMessageContextMenu(e, msg);
window.showPinnedMessages = () => MessageActions.showPinnedMessages();
// Search modal bridge (the header search button and Ctrl+K call the bare global).
window.showSearchModal = () => MessageActions.showSearchModal();
// Readers-list bridges (these live on MessageUI; expose them globally for the
// message-state ack path and the read-receipt status icon click).
window.showReadersList = (message) => MessageActions.showReadersList(message);
window.updateReadersList = (message) => {
    if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.updateReadersList === 'function') {
        window.MessageUI.updateReadersList(message);
    }
};

MessageActions.computePinnedWindow = computePinnedWindow;
MessageActions.PINNED_WINDOW_THRESHOLD = PINNED_WINDOW_THRESHOLD;

export { MessageActions, computePinnedWindow, resolveMessageActionAccess };
