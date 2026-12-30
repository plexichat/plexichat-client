/**
 * Message UI Module
 * Handles HTML generation, DOM manipulation, and event listeners.
 *
 * The search modal lives in message-ui-search.js and the dialogs/previews in
 * message-ui-dialogs.js; both install on this object, so `window.MessageUI`
 * keeps the same shape.
 */

import { escapeAttribute, escapeHtml, escapeCssSelector, sanitizePresenceClass, setSafeInnerHtml } from './message-sanitize.js';
import { isCompactGroupLast, shouldCompactMessage, stampCompactGroupLast } from './message-grouping.js';
import { readStorage } from '../../storage.js';
import { getReactionSignature } from './reaction-aggregate.js';
import { getReaderNames, getReaderSignature } from './reader-signature.js';
import { typingStatusText, ensureTypingLiveRegion, needsTypingAnnouncement } from './typing-live-region.js';
import { installMessageSearchUi, MAX_SEARCH_RESULTS } from './message-ui-search.js';
import { installMessageDialogs } from './message-ui-dialogs.js';

const messageUi = (function () {
    return {
        MAX_SEARCH_RESULTS,
        _lastRenderTime: 0,
        RENDER_THROTTLE_MS: 500,

        // Incoming messages often arrive in bursts (gateway backfill, a busy
        // channel, or a reconnect replay). Appending each row as it arrives
        // forces a layout/read/scroll cycle per message. Queue them and do one
        // fragment append + one scroll + one ack per animation frame instead.
        _pendingAppends: [],
        _appendFrame: 0,

        queueMessageAppend(message, handlers) {
            this._pendingAppends.push({ message, handlers });
            if (this._appendFrame) return;
            const flush = () => {
                this._appendFrame = 0;
                this.flushMessageAppends();
            };
            if (typeof requestAnimationFrame === 'function') {
                this._appendFrame = requestAnimationFrame(flush);
            } else {
                // Node/test environment without a frame scheduler: a microtask
                // still coalesces a synchronous burst into one DOM update.
                this._appendFrame = -1;
                Promise.resolve().then(flush);
            }
        },

        flushMessageAppends() {
            const items = this._pendingAppends.splice(0);
            if (items.length === 0) return 0;
            const list = document.getElementById("messages-list");
            if (!list) return 0;

            const channelId = String(window.AppState?.currentChannel?.id ?? '');
            const batch = items.filter(({ message }) => String(message.channel_id) === channelId);
            if (batch.length === 0) return 0;

            const container = list.closest(".messages-container") || list.parentElement;
            const scroller = window.MessageScroller;
            const wasAtBottom = scroller && typeof scroller.isNearBottom === 'function'
                ? scroller.isNearBottom(container, 150)
                : true;
            list.querySelector(".no-messages")?.remove();

            const handlers = {
                setupMessageEventHandlers: (batch[0].handlers && batch[0].handlers.setupMessageEventHandlers)
                    || window.setupMessageEventHandlers
                    || undefined,
            };
            const fragment = document.createDocumentFragment();
            const myId = String(window.AppState?.currentUser?.id || window.AppState?.currentUser?.user_id || "");
            let anyOwn = false;
            let lastMessage = null;
            // Every message in `batch` was pushed onto the channel array before
            // it was queued, so the batch occupies the tail of that array. Index
            // that tail by id once and give each appended row its real position.
            // Using the last index for every row made the first row of a burst
            // carry a compact flag that disagreed with _shouldCompactAt(); the
            // next repaint then rebuilt it needlessly. Matching the canonical
            // context at append time keeps its _signature stable across repaints.
            const channelMessages = window.AppState.messages[channelId] || [];
            const tailStart = Math.max(0, channelMessages.length - batch.length);
            const indexById = new Map();
            for (let i = tailStart; i < channelMessages.length; i += 1) {
                indexById.set(String(channelMessages[i]?.id), i);
            }
            for (const { message } of batch) {
                const idx = indexById.has(String(message.id))
                    ? indexById.get(String(message.id))
                    : channelMessages.length - 1;
                const el = this.createMessageElement(message, channelMessages, idx, handlers);
                if (el) fragment.appendChild(el);
                if (String(message.author_id) === myId || message._isOwnMessage) anyOwn = true;
                lastMessage = message;
            }
            // One DOM insertion for the entire burst.
            list.appendChild(fragment);

            if (wasAtBottom || anyOwn) {
                // One scroll/resize-observer setup instead of one per message.
                if (scroller && typeof scroller.scrollToBottom === 'function') scroller.scrollToBottom(true);
                if (!anyOwn && lastMessage && typeof window.PlexiAPI?.acknowledgeMessages === 'function'
                    && typeof document.hasFocus === 'function' && document.hasFocus()) {
                    setTimeout(() => window.PlexiAPI.acknowledgeMessages(channelId, lastMessage.id), 100);
                }
            } else if (window.MessageState && typeof window.MessageState.incrementUnreadBelow === 'function') {
                // One badge bump for the burst rather than one per message.
                window.MessageState.incrementUnreadBelow();
            }
            return batch.length;
        },

        // Rows are reused across repaints unless a render-relevant field
        // changed. Presence is deliberately excluded: status flips are applied
        // in place by updatePresenceInDOM so they never rebuild the list, and
        // typing events only touch the indicator.
        messageSignature(message, compact = false) {
            // Reaction tallies are mutated in place by reaction events; the
            // memo is keyed by message id and invalidated at every such site
            // (message-reactions.js / message-state.js) before this repaint.
            const reactions = getReactionSignature(message);
            // Read receipts are another server-controlled array that is walked
            // on every repaint. The bounded memo returns the identical string
            // while read_by is unchanged; the identity/length guards plus the
            // explicit invalidateReaderSignature() on every in-place push mean
            // a new reader can never leave a stale signature on a row.
            const readers = getReaderSignature(message);
            return [
                String(message.id ?? ''), String(message.content ?? ''),
                String(message.edited_at ?? ''), String(message.author_id ?? ''),
                String(message.author_username ?? ''), String(message.reply_to_id ?? ''),
                String(message.deleted === true), String(message.metadata?.automod_removed === true),
                String(message.metadata?.system === true), String(message.message_type ?? ''),
                String(message.embeds_suppressed === true), String(message.metadata?.embeds_suppressed === true),
                reactions, readers, String(message.read_count || 0),
                String(message.delivery_count || 0), String((message.attachments || []).length),
                String((message.embeds || []).length), String(compact ? 1 : 0),
                message.poll ? JSON.stringify(message.poll) : '',
            ].join('|');
        },

        _shouldCompactAt(messages, index) {
            const compactEnabled = AppState.messagingSettings?.compact_messages_enabled
                ?? (readStorage('plexichat-compact-messages-enabled') !== 'false');
            if (!compactEnabled) return false;
            return shouldCompactMessage(messages, index);
        },

        /**
         * Update presence dots for one author — or a whole Set of authors — in
         * place; never rebuild rows. A gateway burst passes a Set so every
         * affected dot is patched with a single DOM query instead of one query
         * (and one full row scan) per frame.
         */
        updatePresenceInDOM(authorId, authorIds = null) {
            let updated = 0;
            const many = authorIds instanceof Set;
            document.querySelectorAll('.message[data-author-id]').forEach((row) => {
                const rowAuthor = String(row.dataset.authorId);
                if (many ? !authorIds.has(rowAuthor) : rowAuthor !== String(authorId)) return;
                const dot = row.querySelector('.presence-dot');
                if (!dot) return;
                const status = (typeof window.getAuthorPresence === 'function'
                    ? window.getAuthorPresence(rowAuthor)
                    : 'offline') || 'offline';
                // `status` comes from server presence payloads and is written
                // straight to `className`. Normalise it to the styled tokens
                // so a crafted "online hidden admin-badge" cannot inject extra
                // CSS classes (UI redressing) into every message row.
                const presenceClass = sanitizePresenceClass(status);
                const className = `presence-dot ${presenceClass}`;
                if (dot.className !== className) {
                    dot.className = className;
                    // The dot's accessible name was baked into the row at paint
                    // time from the old status class. Refresh it here too so a
                    // screen reader hears the current presence, not a stale one.
                    if (typeof MessageRenderer !== 'undefined'
                        && typeof MessageRenderer.presenceDotLabel === 'function') {
                        dot.setAttribute('aria-label', MessageRenderer.presenceDotLabel(presenceClass));
                    }
                    updated += 1;
                }
            });
            return updated;
        },

        /**
         * Reconcile the existing rows against channel state. Unchanged rows keep
         * their DOM node (and therefore focus, listeners and media state); only
         * rows whose signature changed are rebuilt. Returns counters so perf
         * tests can assert how little work a repaint performed.
         */
        patchMessages(channelId, handlers) {
            const list = document.getElementById('messages-list');
            const result = { reused: 0, replaced: 0, removed: 0, total: 0, virtual: false };
            if (!list) return result;
            if (list._virtual) { result.virtual = true; return result; }

            const messages = AppState.messages[channelId] || [];
            // A row whose signature changed is rebuilt, destroying the control
            // the reader was operating. A reaction toggle repaints exactly the
            // row holding the activated chip, so a keyboard user who pressed
            // Enter/Space on it was dropped to <body> and had to Tab from the
            // top of the page again. Capture focus before the patch and put it
            // back on the equivalent control afterwards.
            const active = document.activeElement;
            const focusedRow = active && typeof list.contains === 'function'
                && list.contains(active) && typeof active.closest === 'function'
                ? active.closest('.message')
                : null;
            const focusedChip = focusedRow && active.classList?.contains('reaction')
                ? { messageId: String(focusedRow.dataset.messageId ?? ''), emoji: String(active.dataset?.emoji ?? '') }
                : null;
            const existing = new Map();
            list.querySelectorAll('.message').forEach((el) => {
                existing.set(String(el.dataset.messageId), el);
            });
            // The unread divider is not a message row. Take it out before
            // ordering: left in place it makes every row above it look out of
            // position, so the minimal-move pass below would shuffle them all
            // after it. It is re-seated once the rows are settled.
            const dividers = list.querySelectorAll('.last-read-divider');
            const divider = dividers[0] || null;
            for (let i = 0; i < dividers.length; i += 1) dividers[i].remove();

            const wanted = new Set();
            const ordered = [];
            const rendered = new Map();
            result.total = messages.length;

            messages.forEach((message, index) => {
                const id = String(message.id ?? '');
                wanted.add(id);
                const signature = this.messageSignature(message, this._shouldCompactAt(messages, index));
                let el = existing.get(id);
                if (el && el._signature === signature) {
                    result.reused += 1;
                } else {
                    const fresh = this.createMessageElement(message, messages, index, handlers);
                    fresh._signature = signature;
                    if (el) el.remove();
                    el = fresh;
                    result.replaced += 1;
                }
                ordered.push(el);
                rendered.set(id, el);
            });
            existing.forEach((el, id) => {
                if (!wanted.has(id)) { el.remove(); result.removed += 1; }
            });
            // Place the rows in message order with the fewest DOM moves.
            // Blindly re-appending every row forced n remove+insert pairs on
            // every repaint even when nothing changed. Walking backwards from
            // the last row and inserting only when a row is not already
            // immediately before its successor costs zero moves for an
            // unchanged list and moves only the rows that really changed
            // position (identity, listeners and media state are still kept).
            let next = null;
            for (let i = ordered.length - 1; i >= 0; i -= 1) {
                const el = ordered[i];
                const inPlace = next ? el.nextSibling === next : el === list.lastChild;
                if (!inPlace) list.insertBefore(el, next);
                next = el;
            }
            stampCompactGroupLast(list);
            // Re-seat focus only when the focused row was actually rebuilt: a
            // reused row still owns the original chip. When the toggled chip is
            // gone (its count reached zero) fall back to the message row, which
            // is a tabindex="0" landmark, rather than leaving focus on <body>.
            if (focusedChip && rendered.get(focusedChip.messageId) !== focusedRow) {
                const row = rendered.get(focusedChip.messageId);
                if (row) {
                    const chips = row.querySelectorAll('.reaction');
                    let target = null;
                    for (let i = 0; i < chips.length; i += 1) {
                        if (String(chips[i].dataset?.emoji ?? '') === focusedChip.emoji) { target = chips[i]; break; }
                    }
                    if (!target && row.hasAttribute('tabindex')) target = row;
                    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
                }
            }
            this._placeLastReadDivider(list, channelId, messages, rendered, divider);
            return result;
        },

        /**
         * Put the unread divider back at the read boundary after a patch.
         *
         * A full render inserts it before the first unread row; a patch used to
         * leave it wherever it was while rows moved around it, and the first
         * repaint (a reaction toggle, an edit, a presence refresh) dragged
         * "New" above the whole channel. Derive the boundary from the live read
         * marker again so a patch is positionally identical to a full render:
         * before the first unread row, or gone when nothing is unread.
         * `rendered` maps message id to its mounted row; `divider` is the
         * detached node rescued from the list (or null).
         */
        _placeLastReadDivider(list, channelId, messages, rendered, divider = null) {
            const lastRead = (AppState.lastRead || {})[String(channelId)];
            const lastReadIndex = lastRead && lastRead.messageId
                ? messages.findIndex((m) => String(m.id) === String(lastRead.messageId))
                : -1;
            const firstUnread = lastReadIndex >= 0 ? messages[lastReadIndex + 1] : null;
            const target = firstUnread ? rendered.get(String(firstUnread.id ?? '')) : null;
            if (!target) return;

            let node = divider;
            if (!node) {
                node = document.createElement('div');
                node.className = 'last-read-divider';
                node.setAttribute('role', 'separator');
                node.setAttribute('aria-label', 'New messages');
                setSafeInnerHtml(node, '<span class="last-read-label">— New —</span>');
            }
            target.parentNode.insertBefore(node, target);
        },

        // --- View error boundary -------------------------------------------
        // A render bug (malformed payload, a throwing event-handler setup, an
        // async paint rejecting) used to abort the paint halfway: the shared
        // list kept the previous channel's rows or a blank skeleton, no
        // recovery was offered, and the rejection escaped from selectChannel
        // / gateway callbacks as an unhandled error. Every paint now runs
        // inside this boundary. On failure it replaces the list with one
        // alert that offers Retry and Return, and it remembers the last
        // channel that painted so Return has a real target.
        _lastGoodChannelId: null,
        _renderErrorRetrying: false,

        _renderGuarded(label, channelId, handlers, render) {
            try {
                const result = render();
                if (result && typeof result.then === 'function') {
                    // An async paint rejects later; that is the same failure as
                    // a throw and must never surface as an unhandled rejection.
                    result.then(
                        () => this._markRenderSuccess(channelId),
                        (err) => this._showRenderError(channelId, handlers, err, label),
                    );
                } else {
                    this._markRenderSuccess(channelId);
                }
                return result;
            } catch (err) {
                this._showRenderError(channelId, handlers, err, label);
                return undefined;
            }
        },

        _markRenderSuccess(channelId) {
            this._lastGoodChannelId = String(channelId);
            const list = document.getElementById('messages-list');
            if (list) delete list.dataset.renderError;
        },

        _showRenderError(channelId, handlers, error, label) {
            // The original error goes to the console only: the user-facing
            // copy below is fixed text, never a message or a stack trace.
            console.error(`[MessageUI] ${label || 'render'} failed:`, error);
            const list = document.getElementById('messages-list');
            if (!list) return;
            if (window.MessageVirtualList && typeof window.MessageVirtualList.clear === 'function') {
                window.MessageVirtualList.clear(list);
            }
            list.removeAttribute('aria-busy');
            list.dataset.renderError = '1';

            const state = document.createElement('div');
            state.className = 'empty-state messages-render-error';
            state.setAttribute('role', 'alert');

            const title = document.createElement('p');
            title.className = 'messages-render-error-title';
            title.textContent = 'This conversation could not be displayed.';
            const hint = document.createElement('p');
            hint.className = 'messages-render-error-hint';
            hint.textContent = 'The message list failed to render. You can retry, or return to the previous view.';
            const actions = document.createElement('div');
            actions.className = 'messages-render-error-actions';

            const retry = document.createElement('button');
            retry.type = 'button';
            retry.className = 'btn btn-secondary messages-render-retry';
            retry.textContent = 'Retry';
            retry.setAttribute('aria-label', 'Retry loading messages');
            retry.addEventListener('click', () => {
                // Re-entry guard: a retry that fails again rebuilds this state,
                // so a double click cannot start two overlapping paints.
                if (this._renderErrorRetrying) return;
                this._renderErrorRetrying = true;
                retry.disabled = true;
                retry.setAttribute('aria-busy', 'true');
                try {
                    this.renderMessages(channelId, handlers, true);
                } finally {
                    this._renderErrorRetrying = false;
                }
                // On success the list holds messages and no boundary; on a
                // repeated failure _showRenderError rebuilt it, so focus the
                // fresh Retry instead of the detached one.
                const again = list.querySelector('.messages-render-retry');
                if (again) {
                    if (typeof again.focus === 'function') again.focus();
                } else {
                    const target = document.getElementById('message-input') || list;
                    if (target && typeof target.focus === 'function') {
                        if (target === list && !target.hasAttribute('tabindex')) {
                            target.setAttribute('tabindex', '-1');
                        }
                        target.focus();
                    }
                }
            });

            const back = document.createElement('button');
            back.type = 'button';
            back.className = 'btn btn-secondary messages-render-return';
            back.textContent = 'Return';
            back.setAttribute('aria-label', 'Return to the previous view');
            back.addEventListener('click', () => this._returnFromRenderError(channelId));

            actions.append(retry, back);
            state.append(title, hint, actions);
            list.replaceChildren(state);
        },

        _returnFromRenderError(channelId) {
            const previous = this._lastGoodChannelId != null
                && String(this._lastGoodChannelId) !== String(channelId)
                ? this._lastGoodChannelId
                : null;
            const navigate = (run) => {
                try {
                    const result = run();
                    if (result && typeof result.catch === 'function') {
                        result.catch((err) => console.error('[MessageUI] Return navigation failed:', err));
                    }
                } catch (err) {
                    console.error('[MessageUI] Return navigation failed:', err);
                }
            };
            if (previous != null && typeof window.selectChannel === 'function') {
                navigate(() => window.selectChannel(previous));
                return;
            }
            if (typeof window.selectServer === 'function') {
                navigate(() => window.selectServer('home', false));
                return;
            }
            // Last resort: reveal the chat home surface without navigating.
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        },

        renderMessages(channelId, handlers, force, restoreTarget) {
            return this._renderGuarded(
                'renderMessages',
                channelId,
                handlers,
                () => this._renderMessages(channelId, handlers, force, restoreTarget),
            );
        },

        _renderMessages(channelId, handlers, force, restoreTarget) {
            const now = Date.now();
            // Only throttle repeated re-renders of the SAME channel (e.g. rapid WS
            // events). A channel switch, or a forced post-fetch render, must always
            // paint so the instant cache render is never silently dropped.
            const sameChannel = String(channelId) === String(this._lastRenderedChannelId);
            if (!force && sameChannel && now - this._lastRenderTime < this.RENDER_THROTTLE_MS) {
                // Coalesce WS event bursts, but always schedule a trailing paint so
                // the newest state is never dropped (e.g. a single reaction event
                // that lands right after the channel-open render).
                if (this._throttleTimer) clearTimeout(this._throttleTimer);
                this._throttleTimer = setTimeout(() => {
                    this._throttleTimer = null;
                    this.renderMessages(channelId, handlers, true);
                }, this.RENDER_THROTTLE_MS - (now - this._lastRenderTime));
                return;
            }
            // A pending trailing-paint timer captured the OLD channelId in its
            // closure. If we got here via a channel switch or a forced render, drop
            // it so it can never paint a stale channel over the current one.
            if (this._throttleTimer) {
                clearTimeout(this._throttleTimer);
                this._throttleTimer = null;
            }
            this._lastRenderTime = now;
            this._lastRenderedChannelId = String(channelId);

            const list = document.getElementById("messages-list");
            if (!list) return;

            const messages = AppState.messages[channelId] || [];
            if (messages.length === 0) {
                if (window.MessageVirtualList) window.MessageVirtualList.clear(list);
                setSafeInnerHtml(list, typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.emptyStateHTML === 'function'
                    ? MessageRenderer.emptyStateHTML()
                    : '<div class="no-messages">No messages yet. Start the conversation!</div>');
                return;
            }

            // Windowed rendering for large channels (see message-virtual-list).
            const virtualOptions = handlers && handlers.virtual;
            if (window.MessageVirtualList && typeof window.MessageVirtualList.shouldVirtualize === 'function'
                && window.MessageVirtualList.shouldVirtualize(messages, virtualOptions || {})) {
                const container = list.closest(".messages-container") || list.parentElement;
                const lastRead = AppState.lastRead[String(channelId)];
                const lastReadIndex = lastRead && lastRead.messageId
                    ? messages.findIndex(m => String(m.id) === String(lastRead.messageId))
                    : -1;
                const viewport = window.MessageVirtualList.measure(container);
                // A channel switch already knows the offset its restore will
                // apply. Mount that window on the first paint: otherwise the
                // window is built at the outgoing channel's offset and rebuilt
                // when the restored scroll event lands, doubling row work.
                if (Number.isFinite(restoreTarget)) {
                    viewport.scrollTop = Math.max(0, Number(restoreTarget));
                }
                return window.MessageVirtualList.renderWindow(
                    list,
                    messages,
                    (msg, all, index, h) => this.createMessageElement(msg, all, index, h),
                    viewport,
                    {
                        handlers,
                        lastReadIndex,
                        channelId,
                        container,
                        // A repaint of a virtualized channel used to rebuild
                        // every mounted row. The row signature is the same one
                        // patchMessages() trusts, so unchanged rows are kept
                        // and a fully unchanged repaint skips the DOM.
                        rowSignature: (msg, all, index) => this.messageSignature(msg, this._shouldCompactAt(all, index)),
                        reuseUnchanged: true,
                        reuseKey: 'message-ui/row-signature/v1',
                    },
                );
            }
            if (window.MessageVirtualList) window.MessageVirtualList.clear(list);

            // A repaint of the same channel can reuse every unchanged row.
            // Presence/typing events therefore cost no message DOM work at all.
            if (list.dataset.renderedChannel === String(channelId) && list.querySelector('.message')) {
                const patched = this.patchMessages(channelId, handlers);
                if (!patched.virtual) return patched;
            }

            const INITIAL_RENDER_COUNT = 100;
            const totalCount = messages.length;
            const startIndex = Math.max(0, totalCount - INITIAL_RENDER_COUNT);
            const fragment = document.createDocumentFragment();

            if (startIndex > 0) {
                const placeholder = document.createElement("div");
                placeholder.className = "messages-load-more-placeholder";
                setSafeInnerHtml(placeholder, `<button class="btn-load-more">Load older messages (${escapeHtml(String(startIndex))})</button>`);
                placeholder.querySelector('button').onclick = () => this.renderFullConversation(channelId, handlers, true);
                fragment.appendChild(placeholder);
            }

            // Find last read position for the last-read divider
            const lastReadInfo = AppState.lastRead[String(channelId)];
            let lastReadIndex = -1;
            if (lastReadInfo && lastReadInfo.messageId) {
                lastReadIndex = messages.findIndex(m => String(m.id) === String(lastReadInfo.messageId));
            }

            // Insert last-read divider
            let dividerInserted = false;
            messages.slice(startIndex).forEach((msg, i) => {
                const globalIndex = startIndex + i;
                if (!dividerInserted && lastReadIndex >= 0 && globalIndex > lastReadIndex) {
                    const divider = document.createElement("div");
                    divider.className = "last-read-divider";
                    divider.setAttribute("role", "separator");
                    divider.setAttribute("aria-label", "New messages");
                    setSafeInnerHtml(divider, '<span class="last-read-label">— New —</span>');
                    fragment.appendChild(divider);
                    dividerInserted = true;
                }
                const el = this.createMessageElement(msg, messages, globalIndex, handlers);
                fragment.appendChild(el);
            });

            list.innerHTML = "";
            list.appendChild(fragment);
            stampCompactGroupLast(list);
            list.dataset.renderedChannel = String(channelId);
        },

        renderFullConversation(channelId, handlers, force) {
            return this._renderGuarded(
                'renderFullConversation',
                channelId,
                handlers,
                () => this._renderFullConversation(channelId, handlers, force),
            );
        },

        _renderFullConversation(channelId, handlers, force) {
            const now = Date.now();
            // Bail first: if we're still inside the throttle window, leave the
            // pending trailing-paint timer alive so the newest state still gets
            // painted when it fires. Only once we actually render here should the
            // pending timer be dropped (its forced re-render would be redundant).
            // An explicit force (e.g. the Load-older-messages button) bypasses
            // the throttle entirely — previously a click inside the 500ms window
            // returned silently and the click was lost forever.
            if (!force && now - this._lastRenderTime < this.RENDER_THROTTLE_MS) {
                if (!this._fullConvTimer) {
                    this._fullConvTimer = setTimeout(() => {
                        this._fullConvTimer = null;
                        this.renderFullConversation(channelId, handlers, true);
                    }, this.RENDER_THROTTLE_MS - (now - this._lastRenderTime));
                }
                return;
            }
            if (this._throttleTimer) {
                clearTimeout(this._throttleTimer);
                this._throttleTimer = null;
            }
            this._lastRenderTime = now;

            const list = document.getElementById("messages-list");
            const messages = AppState.messages[channelId] || [];
            if (!list || messages.length === 0) return;

            const lastReadInfo = AppState.lastRead[String(channelId)];
            let lastReadIndex = -1;
            if (lastReadInfo && lastReadInfo.messageId) {
                lastReadIndex = messages.findIndex(m => String(m.id) === String(lastReadInfo.messageId));
            }

            const html = [];
            messages.forEach((msg, i) => {
                // Insert last-read divider before the first unread message
                if (lastReadIndex >= 0 && i === lastReadIndex + 1) {
                    html.push('<div class="last-read-divider" role="separator" aria-label="New messages"><span class="last-read-label">— New —</span></div>');
                }
                html.push(this.createMessageHTML(msg, this._shouldCompactAt(messages, i)));
            });
            setSafeInnerHtml(list, html.join(""));
        stampCompactGroupLast(list);

            const messageById = new Map(messages.map((m) => [String(m.id), m]));
            list.querySelectorAll(".message").forEach((el) => {
                const msgId = el.dataset.messageId;
                const msg = messageById.get(String(msgId));
                if (msg && handlers && typeof handlers.setupMessageEventHandlers === 'function') {
                    handlers.setupMessageEventHandlers(el, msg);
                }
                const avatarEl = el.querySelector('.message-avatar');
                if (avatarEl && msg && typeof loadAvatarByUserId === 'function') {
                    loadAvatarByUserId(avatarEl, msg.author_id);
                }
                if (msg && typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.labelMessageRow === 'function') {
                    MessageRenderer.labelMessageRow(el, msg);
                }
            });
        },
        updateMessageStatusInDOM(messageId, message) {
            // messageId ultimately comes from gateway/REST message payloads, i.e.
            // untrusted data. Interpolating it verbatim into an attribute selector
            // is a selector-injection sink: a value like
            //   x"],[data-message-id="victim
            // turns this into `[data-message-id="x"],[data-message-id="victim"]`
            // and makes us mutate (and attach an onclick to) an unrelated row --
            // or throw a SyntaxError that aborts the whole ack handler. Escape it
            // the same way the other DOM lookups in this module do.
            const safeMessageId = escapeCssSelector(String(messageId ?? ''));
            const msgEl = document.querySelector(`[data-message-id="${safeMessageId}"]`);
            if (!msgEl) return;

            const statusEl = msgEl.querySelector('.status-icon');
            if (!statusEl) return;

            const readCount = message.read_by?.length || message.read_count || 0;
            const deliveryCount = message.delivery_count || 0;

            let state, glyph;
            if (readCount > 0) {
                state = 'read';
                glyph = '<i class="ph ph-checks" aria-hidden="true"></i>';
            } else if (deliveryCount > 0) {
                state = 'delivered';
                glyph = '<i class="ph ph-checks" aria-hidden="true"></i>';
            } else {
                state = 'sent';
                glyph = '<i class="ph ph-check" aria-hidden="true"></i>';
            }

            const readerNames = getReaderNames(message);
            statusEl.className = `status-icon ${state}`;
            statusEl.title = readerNames ? `Read by: ${readerNames}` : '';
            statusEl.innerHTML = glyph;

            if (state === 'read') {
                // The tick is a real button (it opens the readers list); the
                // other states are inert, so they stay disabled and out of the
                // tab order.
                statusEl.disabled = false;
                if (typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.readReceiptLabel === 'function') {
                    statusEl.setAttribute('aria-label', MessageRenderer.readReceiptLabel(readCount, readerNames));
                }
                statusEl.onclick = (e) => {
                    e.stopPropagation();
                    if (typeof window.showReadersList === 'function') window.showReadersList(message);
                };
            } else {
                statusEl.disabled = true;
                // Sent/delivered ticks are inert, but they still need an
                // accessible name: removing it left screen-reader users with
                // an unlabeled glyph and no way to tell delivery progress.
                if (typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.deliveryStatusLabel === 'function') {
                    statusEl.setAttribute('aria-label', MessageRenderer.deliveryStatusLabel(state));
                }
                statusEl.onclick = null;
            }
        },

        createMessageElement(msg, messages, globalIndex, handlers) {
            const shouldCompact = this._shouldCompactAt(messages, globalIndex);

            const temp = document.createElement("div");
            setSafeInnerHtml(temp, this.createMessageHTML(msg, shouldCompact));
            const el = temp.firstElementChild;
            if (shouldCompact && isCompactGroupLast(messages, globalIndex)) {
                el.classList.add('message-compact-group-last');
            }

            if (handlers && typeof handlers.setupMessageEventHandlers === 'function') {
                handlers.setupMessageEventHandlers(el, msg);
            }

            const avatarEl = el.querySelector('.message-avatar');
            if (avatarEl && typeof loadAvatarByUserId === 'function') {
                loadAvatarByUserId(avatarEl, msg.author_id);
            }

            this.hydrateMessageAuthor(el, msg);
            // The row builder is shared with MessageRenderer; keep the
            // accessible name in sync for rows it creates directly.
            if (typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.labelMessageRow === 'function') {
                MessageRenderer.labelMessageRow(el, msg);
            }
            el._signature = this.messageSignature(msg, shouldCompact);
            return el;
        },

        /**
         * Resolve a missing author name (rendered as "Unknown User") from the
         * user cache, falling back to a one-time API fetch. Artifact messages
         * frequently arrive without author_username; without hydration they
         * permanently showed "Unknown User" even for known senders.
         * Only leaves "Unknown User" if the lookup genuinely fails.
         */
        _authorFetchAttempted: null,
        hydrateMessageAuthor(element, message) {
            if (!element || !message || message.author_username) return;
            if (message.author_id == null || String(message.author_id) === "0") return;
            const authorEl = element.querySelector(".message-author");
            if (!authorEl || authorEl.textContent !== "Unknown User") return;

            const authorId = String(message.author_id);
            if (!this._authorFetchAttempted) this._authorFetchAttempted = new Set();

            const apply = (name) => {
                if (!name) return;
                message.author_username = name;
                document.querySelectorAll(`.message[data-author-id="${escapeCssSelector(authorId)}"]`).forEach((row) => {
                    const el = row.querySelector(".message-author");
                    if (el && el.textContent === "Unknown User") el.textContent = name;
                    // The row's accessible name was built from the rendered
                    // text at paint time, so it still says "Unknown User".
                    const rowId = row.dataset.messageId;
                    const rowMessage = AppState.messages?.[message.channel_id || AppState.currentChannel?.id]
                        ?.find((m) => String(m.id) === String(rowId));
                    if (rowMessage && typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.labelMessageRow === 'function') {
                        MessageRenderer.labelMessageRow(row, rowMessage);
                    }
                });
            };

            // 1) IndexedDB users cache (populated by server/member loads).
            const finish = async () => {
                let name = null;
                try {
                    if (typeof window.getCachedUser === "function") {
                        const cached = await window.getCachedUser(authorId);
                        name = cached && (cached.nickname || cached.username || cached.display_name || null);
                    }
                } catch { /* cache unavailable */ }
                if (!name && !this._authorFetchAttempted.has(authorId)) {
                    this._authorFetchAttempted.add(authorId);
                    try {
                        if (typeof PlexiAPI !== "undefined" && typeof PlexiAPI.getUser === "function") {
                            const res = await PlexiAPI.getUser(authorId);
                            const user = res && !res.error ? (res.user || res) : null;
                            if (user) {
                                name = user.nickname || user.username || user.display_name || null;
                                if (name && typeof window.cacheUser === "function") window.cacheUser(user);
                            }
                        }
                    } catch { /* network error — leave Unknown User */ }
                }
                apply(name);
            };
            void finish();
        },

        createMessageHTML(message, shouldCompact = false) {
            // Single source of truth: the canonical MessageRenderer owns the message
            // markup (tombstones, artifact cards, replies, attachments, polls,
            // embeds, reactions, status icons). It is wired through
            // modules/messages/__init__ (see entry-main.js).
            if (typeof MessageRenderer !== 'undefined' && typeof MessageRenderer.createMessageHTML === 'function') {
                return MessageRenderer.createMessageHTML(message, shouldCompact);
            }
            // Defensive fallback if the renderer module is not loaded yet (e.g.
            // in a minimal embed): render a safe plain-text message.
            const escape = (typeof escapeHtml === "function") ? escapeHtml : (value) => String(value ?? "");
            const escapeAttr = (typeof escapeAttribute === "function") ? escapeAttribute : (typeof window.escapeAttribute === "function" ? window.escapeAttribute : escape);
            return `
            <div class="message" role="article" aria-roledescription="Message" tabindex="0" data-message-id="${escapeAttr(String(message.id ?? ""))}" data-author-id="${escapeAttr(String(message.author_id ?? ""))}">
                <div class="message-content">
                    <div class="message-header">
                        <span class="message-author">${escape(message.author_username || "Unknown User")}</span>
                        <span class="message-timestamp">${typeof formatTimestamp === 'function' ? escapeHtml(formatTimestamp(message.created_at)) : ''}</span>
                    </div>
                    <div class="message-text">${escape(message.content || '')}</div>
                </div>
            </div>
        `;
        },







        updateTypingIndicator() {
            let indicator = document.querySelector(".typing-indicator");
            const channelId = AppState.currentChannel?.id;
            const typingUsers = channelId ? Object.values(AppState.typingUsers[channelId] || {}) : [];
            const liveRegion = ensureTypingLiveRegion();
            if (typingUsers.length === 0) {
                indicator?.remove();
                // Clear the announcement too, so a prior account/channel's
                // typist label is never read out after a switch.
                if (liveRegion && needsTypingAnnouncement(liveRegion, '')) liveRegion.textContent = '';
                return;
            }
            const names = typingUsers.map(u => u.username);
            // Typing packets arrive on a timer for every active user. The label
            // only changes when the channel or the visible name list changes,
            // so skip the innerHTML reparse for a repeat of the same state.
            // JSON.stringify escapes delimiter-like characters in server names,
            // so two different user lists cannot collide on one key. The key
            // lives on the element itself, so removing it when nobody is typing
            // cannot leave a stale key behind; the channel is in the key too.
            const renderKey = JSON.stringify([String(channelId ?? ''), names]);
            const text = typingStatusText(names);
            // Mirror into the persistent polite region; comparing textContent
            // avoids re-announcing an unchanged typist list.
            if (liveRegion && needsTypingAnnouncement(liveRegion, text)) liveRegion.textContent = text;
            if (indicator && indicator._typingRenderKey === renderKey) return;
            if (!indicator) {
                indicator = document.createElement("div");
                indicator.className = "typing-indicator";
                const inputContainer = document.getElementById("message-input-container");
                inputContainer?.parentNode?.insertBefore(indicator, inputContainer);
            }
            setSafeInnerHtml(indicator, `<div class="typing-dots"><span></span><span></span><span></span></div><span>${escapeHtml(text)}</span>`);
            indicator._typingRenderKey = renderKey;
        },

    };
})();
installMessageSearchUi(messageUi);
installMessageDialogs(messageUi);
window.MessageUI = window.MessageUI || messageUi;
