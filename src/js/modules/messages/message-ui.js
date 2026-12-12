/**
 * Message UI Module
 * Handles HTML generation, DOM manipulation, and event listeners.
 */

// One debounce implementation shared with every suite/chat search surface
// (see src/js/suite/shared/search.js) — the message-search modal previously
// re-implemented debouncing with ad-hoc setTimeout pairs.
import { createDebounceGate } from '../../suite/shared/search.js';
// Shared loading helper: its message goes through ui/loading.js (the
// localizable loading-copy layer), so the spinner text stays i18n-consistent
// with every other async surface instead of hardcoding markup here.
import { showElementLoading, hideElementLoading } from '../../ui/dom-loading.js';
// Canonical quote-safe escapers (ui/sanitize.js): used directly so markup
// never depends on the window-global bridge installed at app runtime.
import { escapeAttribute, escapeHtml, escapeCssSelector, sanitizeMessageHtml, sanitizePresenceClass, sanitizeUrl, setSafeInnerHtml } from './message-sanitize.js';
import { isCompactGroupLast, shouldCompactMessage, stampCompactGroupLast } from './message-grouping.js';
import { readStorage } from '../../storage.js';
import { getReactionSignature } from './reaction-aggregate.js';
import { getReaderNames, getReaderSignature } from './reader-signature.js';
// Search result counts land in a plain #search-results div from an async
// handler with no toast; mirror them into one persistent polite live region.
import { announceSearchResults, clearSearchResultsStatus, syncSearchResultsOwner } from './search-live-status.js';
// Search results form a composite widget: one tab stop, arrow keys to move
// between rows. Reuse the suite chrome's shared roving-focus helper.
import { createRovingFocus, setRovingTabindex } from '../../suite/shared/roving-tabindex.js';
// The PDF preview dialog belongs to the shared modal stack like the other
// feature dialogs: openModal/closeModal own focus restore, topmost-only
// Escape, the Tab trap and background inert state.
import { openModal, closeModal } from '../../ui/modal.js';
// Search scope chips mirror their selected value into `aria-pressed` as
// well as the visual `.active` class (see search-scope-aria.js).
import { setScopePressed } from './search-scope-aria.js';
// Scope chips are a segmented control: exactly one Tab stop, derived from
// the active scope on render, selection and reset (UX-127).
import { applyScopeRovingTabindex } from './search-scope-tabindex.js';
// Typing announcement policy (stable polite-region semantics + per-frame dedupe)
// is a dependency-free helper so it is verifiable with plain object stubs.
import { TYPING_LIVE_REGION_ID, typingStatusText, ensureTypingLiveRegionSemantics, needsTypingAnnouncement } from './typing-live-region.js';

/**
 * Hard ceiling on how many search-result rows a single render may mount.
 *
 * The search API already pages at 25 rows, but `renderSearchResults` is a
 * globally reachable sink fed by a *server-controlled* array: the legacy
 * per-channel fallback returns the response body verbatim, and any caller can
 * invoke the renderer directly. Without a client-side bound, an oversized or
 * hostile response built one DOM node (plus two listeners) per entry, which is
 * a main-thread DoS. Slicing here keeps the work proportional to a fixed cap
 * and never changes a normally-sized result page.
 */
const MAX_SEARCH_RESULTS = 25;

/** Localizable status copy for the message-search results surface. */
const SEARCH_ERROR_MESSAGE = 'Search is unavailable. Please try again.';

/**
 * Monotonic claim counter for the shared search modal. Module-scoped so it
 * survives closing/reopening the modal and same-tab account switches: every
 * open invalidates searches still in flight from the previous open.
 */
let searchGeneration = 0;

/**
 * Applied scope of the shared search modal. Module-scoped (not per-open) so the
 * scope click handler, `updateResults()` and the reopen reset all read and
 * write the SAME value even though the modal element is built only on the
 * first open and its handlers survive every later open.
 */
let searchActiveScope = "channel";

/**
 * One-shot snapshot of the search context at the moment a result is opened.
 * Opening a result hides the modal; without this, the next
 * `showSearchModal()` reset blanked the query, forced the scope back to
 * "channel", wiped the rows, and dropped the list scroll -- returning to
 * the search meant retyping and re-scrolling. `openResult` captures
 * {account, query, scope, scrollTop}; the next open restores and consumes
 * it. A plain close/reopen (via the X button or overlay) never sets it, so
 * the deliberate fresh-open reset is unchanged. The account is part of the
 * snapshot so a same-tab account switch can never replay the previous
 * account's query or rows.
 */
let searchReturnSnapshot = null;

function currentSearchAccountId() {
    const id = globalThis.window?.AppState?.currentUser?.id
        ?? globalThis.window?.AppState?.currentUser?.user_id;
    return id == null ? '' : String(id);
}

/**
 * Dedicated polite live region for typing status.
 *
 * The visible `.typing-indicator` is created and removed (and its text swapped)
 * silently, so assistive tech is never told that someone started or stopped
 * typing. This persistent, visually hidden region mirrors the same localizable
 * copy through one predictable channel. Keeping it empty whenever nobody is
 * typing preserves account-switch isolation: a previous account's or channel's
 * typist label can never be read out after a switch.
 */

/** Find or create the single, persistent visually-hidden typing live region. */
function ensureTypingLiveRegion() {
    if (typeof document === 'undefined') return null;
    let region = document.getElementById(TYPING_LIVE_REGION_ID);
    if (region) {
        // A stale or clobbered node with this id is reused rather than replaced.
        // Re-assert the polite semantics so typing status is never written into
        // an element that assistive tech will not announce.
        ensureTypingLiveRegionSemantics(region);
        return region;
    }
    const inputContainer = document.getElementById('message-input-container');
    if (!inputContainer || !inputContainer.parentNode) return null;
    region = document.createElement('div');
    region.id = TYPING_LIVE_REGION_ID;
    region.textContent = '';
    // Existing sr-only utility: visually hidden, no layout/style changes.
    ensureTypingLiveRegionSemantics(region);
    inputContainer.parentNode.insertBefore(region, inputContainer);
    return region;
}

window.MessageUI = window.MessageUI || (function () {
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

        renderMessages(channelId, handlers, force) {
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
                return window.MessageVirtualList.renderWindow(
                    list,
                    messages,
                    (msg, all, index, h) => this.createMessageElement(msg, all, index, h),
                    window.MessageVirtualList.measure(container),
                    { handlers, lastReadIndex, channelId, container },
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







        showSearchModal() {
            let modal = document.getElementById("search-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "search-modal";
                modal.className = "modal hidden";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content search-modal-content"><div class="modal-header modal-header-has-close"><h2>Search Messages</h2><span id="search-backend-badge" class="search-backend-badge" title="Search backend"></span><button class="close-btn" data-close aria-label="Close message search dialog" title="Close message search dialog">&times;</button></div><div class="search-container"><div class="search-scope"><button class="scope-btn active" data-scope="channel" aria-pressed="true">This channel</button><button class="scope-btn" data-scope="server" aria-pressed="false">This server</button><button class="scope-btn" data-scope="global" aria-pressed="false">Everywhere</button></div><div class="form-group search-input-group"><input type="text" id="search-input" aria-label="Search messages" role="combobox" aria-autocomplete="list" aria-controls="search-suggestions" aria-expanded="false" placeholder='Search messages... (try: from:alice has:image "exact phrase")' autocomplete="off"><button type="button" id="search-clear" class="icon-btn search-clear" aria-label="Clear message search" title="Clear search" hidden>&times;</button><div id="search-suggestions" class="search-suggestions hidden" role="listbox" aria-label="Search suggestions"></div></div><div class="search-hint">Filters: <code>from:user</code> <code>in:#channel</code> <code>has:image</code> <code>before:2024-01-01</code> <code>mentions:me</code></div><div class="saved-searches" id="saved-searches"><div class="saved-searches-header"><span id="saved-searches-title" class="saved-searches-title">Saved searches</span><button type="button" id="search-save" class="saved-search-save" hidden>Save search</button></div><div id="saved-searches-list" class="saved-searches-list" role="group" aria-labelledby="saved-searches-title"></div><div id="saved-searches-status" class="saved-searches-status" role="status" aria-live="polite"></div></div><div id="search-health-note" class="search-health-note hidden" role="status" aria-live="polite"></div><div class="search-results" id="search-results"></div></div></div>`;
                document.body.appendChild(modal);
                applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                // Shared debounce gates (suite/shared/search.js): one for the
                // server search, one for suggestions. A sequence counter per
                // gate discards superseded waits (cancel() resolves them early).
                const resultsGate = createDebounceGate();
                const suggGate = createDebounceGate();
                let resultsWaitSeq = 0;
                let suggWaitSeq = 0;
                // Debouncing collapses keystrokes, but it cannot stop a request
                // that already left. Each submitted search claims a generation;
                // a response that lands after a newer claim is dropped instead
                // of repainting the result list with a stale query. The account
                // id is part of the claim because this modal (and its closure)
                // is reused across same-tab account switches: a response from
                // the previous account must never paint into the new one.
                const searchAccount = () => {
                    const id = window.AppState?.currentUser?.id ?? window.AppState?.currentUser?.user_id;
                    return id == null ? '' : String(id);
                };
                const input = modal.querySelector("#search-input");
                const suggEl = modal.querySelector("#search-suggestions");
                // The suggestion strip is the search combobox's popup listbox.
                // Keep aria-expanded in lockstep with visibility on every
                // show/hide path so assistive tech never sees an "expanded"
                // combobox pointing at a hidden listbox (or vice versa).
                const setSearchSuggestionsExpanded = (open) => {
                    input.setAttribute('aria-expanded', open ? 'true' : 'false');
                    suggEl.classList.toggle('hidden', !open);
                };
                modal.querySelectorAll(".scope-btn").forEach(btn => btn.addEventListener("click", () => {
                    modal.querySelectorAll(".scope-btn").forEach(b => {
                        b.classList.remove("active");
                        setScopePressed(b, false);
                    });
                    btn.classList.add("active");
                    setScopePressed(btn, true);
                    searchActiveScope = btn.dataset.scope;
                    applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
                    if (input.value.trim().length >= 2) updateResults();
                }));
                const renderSuggestions = (items) => {
                    // Rebuilding the strip replaces every option node, so an
                    // option holding focus would be detached and keyboard
                    // focus dumped on <body>. Capture the focused
                    // suggestion's stable value first and restore it below;
                    // focus outside the strip is never touched or stolen.
                    const activeEl = document.activeElement;
                    const focusedSugg = (activeEl && activeEl !== suggEl && suggEl.contains(activeEl))
                        ? (activeEl.dataset?.sugg ?? null)
                        : null;
                    const hadStripFocus = focusedSugg !== null;
                    if (!items || items.length === 0) {
                        setSearchSuggestionsExpanded(false);
                        suggEl.innerHTML = "";
                        if (hadStripFocus) input.focus?.();
                        return;
                    }
                    const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
                    // Each hint is an option of the combobox's listbox with an
                    // explicit selected state, so a screen reader can enumerate
                    // the active suggestions instead of seeing anonymous buttons.
                    setSafeInnerHtml(suggEl, items.map(s => `<button type="button" class="sugg-item" role="option" data-sugg="${escAttr(String(s ?? ''))}">${escapeHtml(String(s ?? ''))}</button>`).join(""));
                    setSearchSuggestionsExpanded(true);
                    suggEl.querySelectorAll(".sugg-item").forEach(b => {
                        // aria-selected is applied after the sanitized render
                        // (the message HTML allowlist has no use for it), the
                        // same way the search-result options expose their state.
                        b.setAttribute('aria-selected', 'false');
                        b.addEventListener("click", () => {
                            // Picking collapses the strip around the clicked
                            // option; if that option held focus, hand focus
                            // back to the combobox search field that owns
                            // the listbox instead of stranding it on the
                            // now-hidden option. An unfocused pick (e.g. the
                            // user was on a scope button) steals nothing.
                            const hadFocus = document.activeElement === b;
                            input.value = b.dataset.sugg;
                            setSearchSuggestionsExpanded(false);
                            updateResults();
                            if (hadFocus) input.focus?.();
                        });
                    });
                    if (hadStripFocus) {
                        const restored = [...suggEl.querySelectorAll(".sugg-item")]
                            .find((b) => b.dataset.sugg === focusedSugg);
                        if (restored) {
                            restored.focus?.();
                        } else {
                            input.focus?.();
                        }
                    }
                };
                const updateSuggestions = async () => {
                    const q = input.value;
                    if (!q || q.length < 1) { setSearchSuggestionsExpanded(false); return; }
                    if (typeof PlexiAPI.getSearchSuggestions === "function") {
                        try {
                            const res = await PlexiAPI.getSearchSuggestions(q, 6);
                            const list = res?.suggestions || res?.results || (Array.isArray(res) ? res : []);
                            renderSuggestions(list);
                        } catch {}
                    }
                    // Fallback: local filter hints based on prefix
                    if (suggEl.classList.contains("hidden") && q.endsWith(":")) {
                        renderSuggestions(["from:", "has:image", "has:file", "before:", "after:", "in:", "mentions:"]);
                    }
                };
                const updateResults = async () => {
                    const query = input.value.trim();
                    const gen = ++searchGeneration;
                    const account = searchAccount();
                    const isCurrent = () => gen === searchGeneration && account === searchAccount();
                    // Every branch below wipes the result rows before
                    // renderSearchResults can capture a focused one (the
                    // loading spinner replaces the container contents the
                    // moment a search starts), so a row Tabbed into during
                    // the debounce window would be detached and focus
                    // dumped on <body> -- and renderSearchResults would
                    // then find nothing left to restore. Capture the
                    // focused row's stable message id and index here,
                    // park focus on the owning search field while the
                    // rows are gone, and restore it when fresh results
                    // land. Focus outside the list is never touched.
                    const activeBeforeSearch = document.activeElement;
                    const focusedRowBeforeSearch = (activeBeforeSearch
                        && activeBeforeSearch.classList?.contains("search-result")
                        && container.contains(activeBeforeSearch))
                        ? activeBeforeSearch : null;
                    const focusedSearchId = focusedRowBeforeSearch?.dataset?.messageId || null;
                    const focusedSearchIndex = focusedRowBeforeSearch
                        ? [...container.querySelectorAll(".search-result")].indexOf(focusedRowBeforeSearch)
                        : -1;
                    if (focusedRowBeforeSearch) input.focus?.();
                    if (query.length < 2) {
                        hideElementLoading(container);
                        // The longer query may have left both a result count in
                        // the polite live region and aria-busy on the container.
                        // Its response is fenced by `gen`, so it will never
                        // reach the success/error branches that clear them --
                        // clear both here or assistive tech keeps announcing a
                        // count / busy state for a query that is no longer run.
                        container.removeAttribute('aria-busy');
                        container.innerHTML = '<div class="empty-state"><p>Type at least 2 characters to search</p></div>';
                        clearSearchResultsStatus();
                        return;
                    }
                    // Shared loader (localizable copy via ui/loading.js) replaces
                    // the previous query's rows immediately, so stale results are
                    // never left on screen while this request is in flight.
                    container.setAttribute('aria-busy', 'true');
                    showElementLoading(container, 'Searching messages...');
                    const opts = {};
                    if (searchActiveScope === "channel" && window.AppState?.currentChannel?.id) opts.channelId = window.AppState.currentChannel.id;
                    else if (searchActiveScope === "server" && window.AppState?.currentServer?.id) opts.serverId = window.AppState.currentServer.id;
                    else if (searchActiveScope === "global") opts.global = true;
                    try {
                        const results = await window.searchMessages(query, opts);
                        if (!isCurrent()) return;
                        hideElementLoading(container);
                        container.setAttribute('aria-busy', 'false');
                        this.renderSearchResults(results);
                        // Restore focus captured before the spinner wipe,
                        // but only while it is still parked on the search
                        // field: focus the user moved elsewhere during
                        // the flight is theirs and is never stolen back.
                        // The empty-results landing already left it on
                        // the search field, which owns this listbox.
                        if (focusedRowBeforeSearch && document.activeElement === input) {
                            const rebuiltRows = [...container.querySelectorAll(".search-result")];
                            const sameRowIndex = focusedSearchId
                                ? rebuiltRows.findIndex((el) => (el.dataset?.messageId || null) === focusedSearchId)
                                : -1;
                            const restoreIndex = sameRowIndex >= 0
                                ? sameRowIndex
                                : Math.min(Math.max(focusedSearchIndex, 0), rebuiltRows.length - 1);
                            if (restoreIndex >= 0) {
                                setRovingTabindex(rebuiltRows, restoreIndex);
                                rebuiltRows[restoreIndex]?.focus?.();
                            }
                        }
                        setSearchSuggestionsExpanded(false);
                    } catch {
                        if (!isCurrent()) return;
                        hideElementLoading(container);
                        container.setAttribute('aria-busy', 'false');
                        setSafeInnerHtml(container, `<div class="empty-state search-error-state"><p>${escapeHtml(SEARCH_ERROR_MESSAGE)}</p></div>`);
                        // No result count to announce on failure; drop any
                        // stale count so it is never read out with the error.
                        clearSearchResultsStatus();
                        setSearchSuggestionsExpanded(false);
                    }
                };
                const container = modal.querySelector("#search-results");
                const clearBtn = modal.querySelector("#search-clear");
                // One clear path for the X button and Escape: blank the input,
                // cancel BOTH debounced gates and invalidate their queued
                // callbacks, then bump the generation so a request that already
                // left cannot repaint after the clear. The empty state is drawn
                // synchronously so no stale rows can flash back. The active
                // scope button and AppState account/channel/server are never
                // touched -- clearing a query is not a scope change.
                const clearSearch = () => {
                    resultsGate.cancel();
                    suggGate.cancel();
                    resultsWaitSeq += 1;
                    suggWaitSeq += 1;
                    searchGeneration += 1;
                    input.value = "";
                    setSearchSuggestionsExpanded(false);
                    suggEl.innerHTML = "";
                    if (clearBtn) clearBtn.hidden = true;
                    hideElementLoading(container);
                    container.removeAttribute("aria-busy");
                    container.innerHTML = '<div class="empty-state"><p>Type at least 2 characters to search</p></div>';
                    clearSearchResultsStatus();
                    syncSaveSearchButton();
                    input.focus();
                };
                // --- Saved searches ---------------------------------------
                // Per-user saved queries live on the backend
                // (/search/saved-searches). The tray lists them inside the
                // modal so a query can be re-run or deleted in place, with no
                // page reload. The scope is part of the entry because "this
                // channel" and "everywhere" mean different things for the
                // same text. Bare PlexiAPI is the app-wide facade; tests and
                // embeds may provide only part of it, hence the guards.
                let savedSearchItems = [];
                let savedSearchLoadToken = 0;
                const savedSearchListEl = modal.querySelector('#saved-searches-list');
                const savedSearchStatusEl = modal.querySelector('#saved-searches-status');
                const saveSearchBtn = modal.querySelector('#search-save');
                // Localizable copy for this surface (same convention as
                // SEARCH_ERROR_MESSAGE above).
                const SAVED_SEARCH_COPY = {
                    empty: 'No saved searches yet.',
                    loadError: 'Could not load saved searches.',
                    saveError: 'Could not save this search.',
                    deleteError: 'Could not delete that saved search.',
                    saved: 'Search saved.',
                    deleted: 'Saved search deleted.',
                };
                const SAVED_SEARCH_SCOPES = ['channel', 'server', 'global'];
                const savedSearchApi = () => (
                    typeof PlexiAPI !== 'undefined' ? PlexiAPI : undefined
                );
                const savedSearchScope = (scope) => (
                    SAVED_SEARCH_SCOPES.includes(scope) ? scope : 'global'
                );
                const setSavedSearchStatus = (text) => {
                    if (savedSearchStatusEl) savedSearchStatusEl.textContent = text || '';
                };
                const renderSavedSearches = () => {
                    if (!savedSearchListEl) return;
                    // Replacing the tray DOM destroys whichever run/delete
                    // button had focus, dropping a keyboard user onto <body>
                    // and restarting tab order from the top of the page. The
                    // tray re-renders on every async load (each modal open
                    // re-reads the list), so capture the focused entry and
                    // control here -- the one path every render goes through
                    // -- and restore it on the re-rendered row: the same
                    // entry id if it survived, else the row that took its
                    // place (clamped), else the save action / search input.
                    // Focus outside the tray is never touched or stolen.
                    const activeEl = document.activeElement;
                    const focusedItem = (activeEl && savedSearchListEl.contains(activeEl))
                        ? activeEl.closest?.('.saved-search-item')
                        : null;
                    const focusedId = focusedItem?.dataset?.savedSearchId ?? null;
                    const focusedIndex = focusedItem
                        ? [...savedSearchListEl.querySelectorAll('.saved-search-item')].indexOf(focusedItem)
                        : -1;
                    const focusedControl = activeEl?.classList?.contains('saved-search-delete')
                        ? '.saved-search-delete'
                        : '.saved-search-run';
                    if (savedSearchItems.length === 0) {
                        setSafeInnerHtml(
                            savedSearchListEl,
                            `<p class="saved-searches-empty">${escapeHtml(SAVED_SEARCH_COPY.empty)}</p>`,
                        );
                    } else {
                        setSafeInnerHtml(savedSearchListEl, savedSearchItems.map((item) => {
                            const id = escapeAttribute(String(item.id ?? ''));
                            const name = escapeHtml(String(item.name ?? ''));
                            const scope = savedSearchScope(item.scope);
                            return `<div class="saved-search-item" data-saved-search-id="${id}"><button type="button" class="saved-search-run" title="Run saved search"><span class="saved-search-name">${name}</span><span class="saved-search-scope">${escapeHtml(scope)}</span></button><button type="button" class="saved-search-delete" aria-label="Delete saved search ${name}" title="Delete saved search">&times;</button></div>`;
                        }).join(''));
                    }
                    if (!focusedItem) return;
                    const renderedRows = [...savedSearchListEl.querySelectorAll('.saved-search-item')];
                    const restoredRow = renderedRows.find(
                        (row) => row.dataset.savedSearchId === focusedId,
                    ) || renderedRows[Math.min(Math.max(focusedIndex, 0), renderedRows.length - 1)];
                    const restoredControl = restoredRow?.querySelector(focusedControl)
                        || restoredRow?.querySelector('.saved-search-run');
                    if (restoredControl) {
                        restoredControl.focus();
                    } else if (saveSearchBtn && !saveSearchBtn.hidden) {
                        saveSearchBtn.focus();
                    } else {
                        input.focus();
                    }
                };
                const loadSavedSearches = async () => {
                    const api = savedSearchApi();
                    if (!api || typeof api.listSavedSearches !== 'function') {
                        savedSearchItems = [];
                        renderSavedSearches();
                        return;
                    }
                    const token = ++savedSearchLoadToken;
                    const account = searchAccount();
                    try {
                        const result = await api.listSavedSearches();
                        // A newer load, or a same-tab account switch, must
                        // never paint the previous account's entries.
                        if (token !== savedSearchLoadToken || account !== searchAccount()) return;
                        if (result?.error) {
                            setSavedSearchStatus(SAVED_SEARCH_COPY.loadError);
                            return;
                        }
                        const rows = result?.saved_searches;
                        savedSearchItems = Array.isArray(rows) ? rows : [];
                        renderSavedSearches();
                    } catch {
                        if (token === savedSearchLoadToken) {
                            setSavedSearchStatus(SAVED_SEARCH_COPY.loadError);
                        }
                    }
                };
                const syncSaveSearchButton = () => {
                    if (saveSearchBtn) saveSearchBtn.hidden = !input.value.trim();
                };
                const saveCurrentSearch = async () => {
                    const api = savedSearchApi();
                    const query = input.value.trim();
                    if (!query) return;
                    if (!api || typeof api.createSavedSearch !== 'function') {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.saveError);
                        return;
                    }
                    // The query doubles as the entry name (capped like the
                    // backend field). Saving the same name again refreshes
                    // that entry's query and scope instead of duplicating it.
                    const name = query.slice(0, 100);
                    if (saveSearchBtn) saveSearchBtn.disabled = true;
                    try {
                        const result = await api.createSavedSearch(name, query, searchActiveScope);
                        if (result?.error) {
                            setSavedSearchStatus(result.error.message || SAVED_SEARCH_COPY.saveError);
                            return;
                        }
                        const saved = result?.saved_search;
                        if (saved && saved.id != null) {
                            // Update the tray in place; no list reload needed.
                            const index = savedSearchItems.findIndex(
                                (item) => String(item.id) === String(saved.id),
                            );
                            if (index >= 0) savedSearchItems[index] = saved;
                            else savedSearchItems.unshift(saved);
                            renderSavedSearches();
                        } else {
                            await loadSavedSearches();
                        }
                        setSavedSearchStatus(SAVED_SEARCH_COPY.saved);
                    } catch {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.saveError);
                    } finally {
                        if (saveSearchBtn) saveSearchBtn.disabled = false;
                    }
                };
                const runSavedSearch = (item) => {
                    if (!item) return;
                    const query = String(item.query ?? '');
                    if (!query) return;
                    const scope = savedSearchScope(item.scope);
                    input.value = query;
                    if (clearBtn) clearBtn.hidden = false;
                    resultsGate.cancel();
                    suggGate.cancel();
                    resultsWaitSeq += 1;
                    suggWaitSeq += 1;
                    setSearchSuggestionsExpanded(false);
                    // Reuse the scope chip's own handler so active state,
                    // aria-pressed, roving tabindex, the applied scope and the
                    // search all stay on one path.
                    const scopeBtn = modal.querySelector(`.scope-btn[data-scope="${scope}"]`);
                    if (scopeBtn) {
                        scopeBtn.click();
                    } else {
                        searchActiveScope = scope;
                        void updateResults();
                    }
                    // The chip handler only searches for 2+ characters; a
                    // shorter saved query still needs the short-query state.
                    if (query.trim().length < 2) void updateResults();
                    syncSaveSearchButton();
                    input.focus();
                };
                // Re-rendering the tray destroys the delete button that had
                // focus, which would drop a keyboard user onto <body> and
                // restart their tab order from the top of the page. Move focus
                // to the entry that took the removed row's place (or the last
                // one), then to the save action / search input once the tray
                // is empty. Only do this when focus was inside the tray, so a
                // pointer-driven delete never steals it from somewhere else.
                const restoreSavedSearchFocus = (removedIndex) => {
                    if (!savedSearchListEl) return;
                    const rows = [...savedSearchListEl.querySelectorAll('.saved-search-item')];
                    const target = rows[Math.min(removedIndex, rows.length - 1)];
                    const next = target?.querySelector('.saved-search-run');
                    if (next) {
                        next.focus();
                    } else if (saveSearchBtn && !saveSearchBtn.hidden) {
                        saveSearchBtn.focus();
                    } else {
                        input.focus();
                    }
                };
                const deleteSavedSearch = async (savedId) => {
                    const api = savedSearchApi();
                    if (!api || typeof api.deleteSavedSearch !== 'function') {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.deleteError);
                        return;
                    }
                    const hadFocus = !!savedSearchListEl
                        && savedSearchListEl.contains(document.activeElement);
                    const removedIndex = savedSearchItems.findIndex(
                        (item) => String(item.id) === String(savedId),
                    );
                    try {
                        const result = await api.deleteSavedSearch(savedId);
                        if (result?.error) {
                            setSavedSearchStatus(result.error.message || SAVED_SEARCH_COPY.deleteError);
                            return;
                        }
                        // Drop the row locally: the tray updates in place,
                        // with no page reload and no second list request.
                        savedSearchItems = savedSearchItems.filter(
                            (item) => String(item.id) !== String(savedId),
                        );
                        renderSavedSearches();
                        if (hadFocus) restoreSavedSearchFocus(Math.max(0, removedIndex));
                        setSavedSearchStatus(SAVED_SEARCH_COPY.deleted);
                    } catch {
                        setSavedSearchStatus(SAVED_SEARCH_COPY.deleteError);
                    }
                };
                if (saveSearchBtn) {
                    saveSearchBtn.addEventListener('click', () => { void saveCurrentSearch(); });
                }
                if (savedSearchListEl) {
                    savedSearchListEl.addEventListener('click', (event) => {
                        const itemEl = event.target?.closest?.('.saved-search-item');
                        if (!itemEl) return;
                        const item = savedSearchItems.find(
                            (entry) => String(entry.id) === itemEl.dataset.savedSearchId,
                        );
                        if (event.target.closest('.saved-search-delete')) {
                            void deleteSavedSearch(itemEl.dataset.savedSearchId);
                            return;
                        }
                        if (event.target.closest('.saved-search-run')) runSavedSearch(item);
                    });
                }
                input.addEventListener('input', syncSaveSearchButton);
                // Reopen hooks: the modal element (and this closure) is reused,
                // so a fresh open must hide the save action for the blanked
                // input and re-read the list for the current account.
                modal._savedSearchSync = syncSaveSearchButton;
                modal._savedSearchRefresh = () => { void loadSavedSearches(); };
                renderSavedSearches();
                void loadSavedSearches();
                input.addEventListener("input", () => {
                    if (clearBtn) clearBtn.hidden = !input.value;
                    const suggSeq = ++suggWaitSeq;
                    void suggGate.wait(150).then(() => {
                        if (suggSeq === suggWaitSeq) void updateSuggestions();
                    });
                    const seq = ++resultsWaitSeq;
                    void resultsGate.wait(350).then(() => {
                        if (seq === resultsWaitSeq) void updateResults();
                    });
                });
                input.addEventListener("keydown", (e) => {
                    if (e.key === "Escape") {
                        if (input.value) {
                            e.preventDefault();
                            clearSearch();
                        } else {
                            setSearchSuggestionsExpanded(false);
                        }
                        return;
                    }
                    if (e.key === "Enter") {
                        e.preventDefault();
                        // Invalidate any pending debounced waits, then run now.
                        resultsGate.cancel();
                        suggGate.cancel();
                        resultsWaitSeq += 1;
                        suggWaitSeq += 1;
                        setSearchSuggestionsExpanded(false);
                        void updateResults();
                    }
                });
                if (clearBtn) {
                    clearBtn.addEventListener("click", clearSearch);
                    clearBtn.hidden = !input.value;
                }
                input.addEventListener("blur", () => setTimeout(() => {
                    // Focus may have moved into the suggestion strip itself
                    // (Tab/click onto an option); collapsing then would hide
                    // the listbox around the focused option and strand
                    // focus. Only collapse once focus has left the strip.
                    if (!suggEl.contains(document.activeElement)) {
                        setSearchSuggestionsExpanded(false);
                    }
                }, 200));
            }
            const searchResultsEl = modal.querySelector("#search-results");
            const searchInputEl = modal.querySelector("#search-input");
            // Returning from an opened result restores the one-shot snapshot
            // captured in openResult (same account only); every other open
            // is a fresh search, exactly as before.
            const returnSnapshot = (searchReturnSnapshot
                && searchReturnSnapshot.account === currentSearchAccountId())
                ? searchReturnSnapshot : null;
            searchReturnSnapshot = null;
            const restoredScope = ['channel', 'server', 'global'].includes(returnSnapshot?.scope)
                ? returnSnapshot.scope : 'channel';
            if (searchInputEl) searchInputEl.value = returnSnapshot ? returnSnapshot.query : "";
            // Saved-search tray hooks installed by the creation block above:
            // keep the save action in step with the restored query and re-read
            // the list for whoever is signed in now.
            modal._savedSearchSync?.();
            modal._savedSearchRefresh?.();
            const searchClearBtn = modal.querySelector("#search-clear");
            if (searchClearBtn) searchClearBtn.hidden = !returnSnapshot;
            const defaultScopeBtn = modal.querySelector(`[data-scope="${restoredScope}"]`);
            modal.querySelectorAll(".scope-btn").forEach(b => {
                b.classList.remove("active");
                setScopePressed(b, false);
            });
            if (defaultScopeBtn) {
                defaultScopeBtn.classList.add("active");
                setScopePressed(defaultScopeBtn, true);
            }
            // The modal element (and its handlers) is reused across opens, so
            // the visible reset above must also reset the applied scope.
            // Otherwise the strip shows "This channel" while searches still
            // run with the scope picked on the previous open (e.g. server-wide).
            // On a return-from-result open the applied scope is the restored
            // one, matching the preserved rows underneath it.
            searchActiveScope = restoredScope;
            applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);
            modal.querySelector("#search-suggestions")?.classList.add("hidden");
            // The modal element is reused across opens, so the combobox state
            // must be reset with the popup it describes. Without this, a
            // reopen after a session with visible hints leaves the input
            // announcing an expanded combobox that controls a hidden, empty
            // listbox.
            if (searchInputEl) searchInputEl.setAttribute("aria-expanded", "false");
            const suggEl2 = modal.querySelector("#search-suggestions");
            if (suggEl2) suggEl2.innerHTML = "";
            // fetch backend health for low-resource vs high-resource indicator
            (async () => {
                const badge = modal.querySelector("#search-backend-badge");
                const note = modal.querySelector("#search-health-note");
                if (!badge) return;
                badge.textContent = "...";
                try {
                    if (typeof PlexiAPI.getSearchHealth === "function") {
                        const h = await PlexiAPI.getSearchHealth();
                        const backend = h?.backend || h?.indexer || "unknown";
                        const isLow = /postgres|sqlite/i.test(backend || "");
                        badge.textContent = isLow ? "low-resource" : backend;
                        badge.title = `Backend: ${backend} (${h?.indexer || ""}) healthy=${h?.healthy}`;
                        badge.className = "search-backend-badge " + (isLow ? "low" : "high");
                        if (note) {
                            if (!h?.healthy) {
                                note.textContent = "Search backend degraded — results may be limited to recent messages.";
                                note.classList.remove("hidden");
                            } else if (isLow) {
                                note.textContent = "Low-resource mode (Postgres/SQLite FTS). Typo tolerance disabled.";
                                note.classList.remove("hidden");
                            } else {
                                note.classList.add("hidden");
                            }
                        }
                    } else {
                        badge.textContent = "";
                    }
                } catch { badge.textContent = ""; }
            })();
            // A fresh open supersedes anything still in flight from a prior
            // open (including a same-tab account switch). Drop a leftover
            // overlay and its busy flag so the new session starts clean.
            searchGeneration += 1;
            // A return-from-result open keeps the preserved rows (and their
            // announced count) instead of swapping in the empty placeholder;
            // the generation bump above still fences any pre-open search.
            if (searchResultsEl && !returnSnapshot) {
                hideElementLoading(searchResultsEl);
                searchResultsEl.removeAttribute('aria-busy');
                searchResultsEl.innerHTML = '<div class="empty-state"><p>Type to search messages... Use filters for precise queries.</p></div>';
                clearSearchResultsStatus();
            }
            modal.classList.remove("hidden");
            modal.querySelector("#search-input").focus();
            if (searchResultsEl && returnSnapshot) {
                searchResultsEl.scrollTop = Number(returnSnapshot.scrollTop) || 0;
            }
        },

        renderSearchResults(messages) {
            const container = document.getElementById("search-results");
            if (!container) return;
            // Every render below replaces the row nodes (the empty branch
            // wipes them outright), so a result row holding focus would be
            // detached and keyboard focus dumped on <body> -- the same
            // rebuild loss renderSuggestions guards against for the
            // suggestion strip, reachable here when a debounced search
            // lands after the user Tabbed into the results. Capture the
            // focused row's stable message id and index first; focus
            // outside the list is never touched or stolen.
            const activeBeforeRender = document.activeElement;
            const focusedRowBefore = (activeBeforeRender && activeBeforeRender.classList?.contains("search-result") && container.contains(activeBeforeRender))
                ? activeBeforeRender
                : null;
            const focusedMessageId = focusedRowBefore?.dataset?.messageId || null;
            const focusedRowIndex = focusedRowBefore
                ? [...container.querySelectorAll(".search-result")].indexOf(focusedRowBefore)
                : -1;
            // Observe the owner at point of use so a same-tab account switch
            // clears a prior account's count even without the shared hook, then
            // mirror the count into the persistent polite live region.
            syncSearchResultsOwner();
            announceSearchResults(Array.isArray(messages) ? messages.length : 0);
            if (!messages || messages.length === 0) {
                container.removeAttribute("role");
                container.removeAttribute("aria-label");
                container.innerHTML = '<div class="empty-state"><p>No messages found.</p></div>';
                // The focused row is gone with the wipe; hand focus to the
                // search field that owns this listbox instead of <body>.
                if (focusedRowBefore) document.getElementById("search-input")?.focus?.();
                return;
            }
            // Bound the DOM this server-controlled response can create. The
            // escaping/sanitization of every surviving row is unchanged.
            const visible = Array.isArray(messages) ? messages.slice(0, MAX_SEARCH_RESULTS) : [];
            // renderSearchResults is a hot path: the debounced search input and
            // cached/deduped responses can repaint with an identical result set.
            // The rows are a pure function of the visible fields below, so skip
            // teardown/rebuild when the signature is unchanged and the rows are
            // still mounted. Keep the key on the host so a rebuilt modal cannot
            // reuse it; force a rebuild if the strip was externally cleared.
            const renderKey = JSON.stringify(visible.map((msg) => [
                msg.id ?? '', msg.channel_id ?? '', msg.server_id ?? '',
                msg.author_username || msg.author_name || '',
                (msg.content || msg.text || '').substring(0, 240),
                msg.highlight || '',
                msg.created_at || msg.timestamp || '',
                msg.score,
            ]));
            if (renderKey === container._searchResultsRenderKey &&
                container.querySelector('.search-result')) return;
            container._searchResultsRenderKey = renderKey;
            setSafeInnerHtml(container, visible.map(msg => {
                const channelLabel = msg.channel_id ? `#${escapeHtml(String(msg.channel_id).slice(-4))}` : "";
                const serverLabel = msg.server_id ? `srv ${escapeHtml(String(msg.server_id).slice(-4))}` : "";
                const snippet = escapeHtml((msg.content || msg.text || "").substring(0, 240));
                // SECURITY: never trust server-provided highlight HTML. Escape
                // it fully, then restore only the literal <mark> tags the
                // search backend is documented to emit; any other markup in a
                // malicious highlight becomes inert text instead of stored XSS.
                let snippetHtml = snippet;
                if (msg.highlight) {
                    // Escape the whole payload first, then restore ONLY the two
                    // literal mark tags the backend emits. Give the opening tag
                    // the theme-aware highlight class (see .search-highlight):
                    // a bare <mark> gets default browser colours that lose
                    // contrast in the light theme. No attribute from the payload
                    // can survive — it stays escaped as inert text.
                    snippetHtml = escapeHtml(String(msg.highlight))
                        .replace(/&lt;mark&gt;/g, '<mark class="search-highlight">')
                        .replace(/&lt;\/mark&gt;/g, "</mark>");
                }
                return `<div class="search-result" data-message-id="${escapeAttribute(String(msg.id ?? ''))}" data-channel-id="${escapeAttribute(String(msg.channel_id ?? ''))}"><div class="search-result-header"><span class="search-author">${escapeHtml(msg.author_username || msg.author_name || "Unknown")}</span><span class="search-meta">${channelLabel} ${serverLabel}</span><span class="search-time">${escapeHtml(formatTimestamp(msg.created_at || msg.timestamp))}</span></div><div class="search-content">${snippetHtml}</div>${msg.score !== undefined ? `<div class="search-score">relevance ${Number(msg.score).toFixed(2)}</div>` : ''}</div>`;
            }).join(""));
            // One activation path shared by mouse and keyboard. The jump must
            // behave identically for a click and for Enter/Space on a row.
            const openResult = async (el) => {
                if (!el) return;
                // Capture the return context BEFORE any channel switch or
                // modal hide below, so reopening the search can restore the
                // query/scope/scroll the user left. Best-effort only:
                // opening the result must never fail because of this.
                try {
                    const query = document.getElementById("search-input")?.value;
                    if (typeof query === 'string' && query) {
                        searchReturnSnapshot = {
                            account: currentSearchAccountId(),
                            query,
                            scope: searchActiveScope,
                            scrollTop: Number(container.scrollTop) || 0,
                        };
                    }
                } catch { /* snapshot unavailable; fresh-open reset applies */ }
                const chanId = el.dataset.channelId;
                const msgId = el.dataset.messageId;
                if (chanId && String(chanId) !== String(window.AppState?.currentChannel?.id)) {
                    if (typeof window.selectChannel === 'function') {
                        try { await window.selectChannel(chanId); } catch {}
                    }
                }
                // UX-56: focus the matched message BEFORE hiding the dialog.
                // Hiding a modal while one of its result rows owns focus drops
                // focus to <body>. Jumping first lets scrollToMessage() focus
                // the message row while the dialog is still visible, so the
                // close cannot strand keyboard/screen-reader focus on <body>.
                if (typeof window.scrollToMessage === 'function') {
                    window.scrollToMessage(msgId);
                }
                document.getElementById("search-modal")?.classList.add("hidden");
            };
            // Composite-widget keyboard model: the list is one tab stop; Up/Down
            // move between rows, Home/End jump, Enter/Space opens. createRovingFocus
            // writes tabindex, so the first row is reachable by Tab from the input
            // and the remaining rows are skipped.
            const rows = [...container.querySelectorAll(".search-result")];
            container.setAttribute("role", "listbox");
            container.setAttribute("aria-label", "Search results");
            const roving = createRovingFocus(rows, {
                orientation: "vertical",
                wrap: true,
                onActivate: (el) => { void openResult(el); },
            });
            // A listbox must expose each option's selected state. This widget
            // follows focus: the row holding the tab stop is the current option.
            // Mirror that into aria-selected and keep it in sync as focus moves
            // so assistive tech can announce which result is active.
            const syncSelected = () => {
                rows.forEach((row) => {
                    row.setAttribute(
                        "aria-selected",
                        row.getAttribute("tabindex") === "0" ? "true" : "false",
                    );
                });
            };
            syncSelected();
            rows.forEach((el) => {
                el.setAttribute("role", "option");
                el.addEventListener("focus", syncSelected);
                el.addEventListener("click", () => { void openResult(el); });
                el.addEventListener("keydown", (event) => {
                    if (!event) return;
                    if (event.key === "Escape") {
                        // Return focus to the search input and dismiss the
                        // suggestion strip instead of trapping focus here.
                        event.preventDefault();
                        event.stopPropagation();
                        document.getElementById("search-input")?.focus();
                        document.getElementById("search-suggestions")?.classList.add("hidden");
                        document.getElementById("search-input")?.setAttribute("aria-expanded", "false");
                        return;
                    }
                    // Tab keeps native behaviour so users can leave the list.
                    if (event.key === "Tab") return;
                    roving.handleKeydown(event);
                    syncSelected();
                });
            });
            if (focusedRowBefore) {
                // Restore through the roving controller so the rebuilt row
                // also takes the tab stop (and aria-selected via the focus
                // sync) and arrow/Enter handling resumes from it, not from
                // the first row: same message id if it survived, else the
                // row clamped into the removed row's place.
                const sameRowIndex = focusedMessageId
                    ? rows.findIndex((el) => (el.dataset?.messageId || null) === focusedMessageId)
                    : -1;
                const restoreIndex = sameRowIndex >= 0
                    ? sameRowIndex
                    : Math.min(Math.max(focusedRowIndex, 0), rows.length - 1);
                if (restoreIndex >= 0) roving.focusAt(restoreIndex);
            }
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

        openPdfPreview(url, filename) {
            let modal = document.getElementById("pdf-preview-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "pdf-preview-modal";
                modal.className = "modal";
                modal.setAttribute("aria-labelledby", "pdf-preview-title");
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-large"><div class="modal-header modal-header-has-close"><h2 id="pdf-preview-title">PDF Preview</h2><button class="close-btn" data-close aria-label="Close PDF preview">&times;</button></div><div class="pdf-preview-body"><iframe id="pdf-preview-iframe" src="about:blank" title="PDF Preview" frameborder="0" sandbox=""></iframe></div><div class="modal-actions"><a id="pdf-download-btn" href="" download="" class="btn btn-primary"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>Download</a><button class="btn btn-secondary" data-close>Close</button></div></div>`;
                document.body.appendChild(modal);
                // Route through the shared modal stack so Escape, the Tab
                // trap and background inert are identical to every other
                // dialog. Local teardown still releases the blob URL and
                // resets the frame before the shared closeModal hides it.
                const closePdfPreview = () => {
                    const iframe = document.getElementById("pdf-preview-iframe");
                    if (iframe) {
                        // WCAG 4.1.2: name the frame after the document it presents.
                        iframe.title = "PDF preview: " + (filename || "document.pdf");
                        if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
                        iframe._oldUrl = null;
                        iframe.src = "about:blank";
                    }
                    closeModal("pdf-preview-modal");
                };
                modal.querySelector(".modal-overlay").addEventListener("click", closePdfPreview);
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", closePdfPreview));
                // Escape belongs to the central topmost-modal handler once the
                // app has bound it. Keep a local fallback for hosts/tests that
                // open this dialog directly, deferred exactly like the eight
                // feature dialogs routed in f18015af.
                document.addEventListener("keydown", (e) => {
                    if (document.documentElement.dataset.modalCloseHandlersBound === "true") return;
                    if (e.key !== "Escape") return;
                    if (modal.classList.contains("hidden")) return;
                    e.preventDefault();
                    closePdfPreview();
                });
            }
            document.getElementById("pdf-preview-title").textContent = filename || "PDF Preview";
            const iframe = document.getElementById("pdf-preview-iframe");
            // Central Escape closes through the shared stack, bypassing the
            // local teardown; release the previous blob URL here too so a new
            // preview never accumulates stale object URLs.
            if (iframe._oldUrl && typeof URL.revokeObjectURL === "function") {
                URL.revokeObjectURL(iframe._oldUrl);
                iframe._oldUrl = null;
            }
            iframe.src = "about:blank";
            let resolvedUrl = url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            if (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/")) {
                resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
            }

            window.PlexiAPI.fetchMediaSecure(resolvedUrl)
                .then(result => {
                    if (result.error) throw new Error(result.error.message);
                    const blobUrl = result.url;
                    iframe.src = blobUrl;
                    const btn = document.getElementById("pdf-download-btn");
                    btn.href = blobUrl;
                    btn.download = filename || "document.pdf";
                    if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
                    iframe._oldUrl = blobUrl;
                })
                .catch(err => {
                    const dl = resolvedUrl + (resolvedUrl.includes('?') ? '&' : '?') + 'download=1';
                    const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
                    const safeDl = escAttr(dl);
                    const safeErr = escapeHtml(err.message || 'The PDF could not be loaded for preview.');
                    iframe.srcdoc = sanitizeMessageHtml(`<div style="color: #eaeaea; background: #1a1a2e; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; font-family: sans-serif; text-align: center; padding: 20px;"><svg viewBox="0 0 24 24" fill="#e94560" width="48" height="48" style="margin-bottom: 15px;"><path d="M13 14h-2V9h2v5zm0 4h-2v-2h2v2zm-12 3h22L12 2 1 21z"/></svg><div style="font-size: 18px; font-weight: bold; margin-bottom: 10px;">Unable to preview PDF</div><div style="font-size: 14px; opacity: 0.8; margin-bottom: 20px;">${safeErr}</div><a href="${safeDl}" target="_blank" rel="noopener noreferrer" aria-label="Download File Instead (opens in a new tab)" style="background: #e94560; color: white; text-decoration: none; padding: 10px 20px; border-radius: 4px; font-weight: bold;">Download File Instead</a></div>`);
                    // Ensure sandbox even if iframe was created before the fix
                    try { iframe.setAttribute('sandbox', ''); } catch {}
                    const btn = document.getElementById("pdf-download-btn"); btn.href = dl; btn.download = filename || "document.pdf";
                });
            openModal("pdf-preview-modal");
        },

        showReportContentModal(message, preselectedAttachmentIndex = null) {
            let modal = document.getElementById("report-content-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "report-content-modal";
                modal.className = "modal";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-content-has-body"><div class="modal-header modal-header-has-close"><h2>Report Content</h2><button class="close-btn" data-close aria-label="Close report content dialog" title="Close report content dialog">&times;</button></div><div class="modal-body"><p style="color: var(--text-muted); margin-bottom: 16px;">Report this content for violating community guidelines. Reports are reviewed by moderators.</p><div id="report-image-preview" style="margin-bottom: 16px; display: none;"><img id="report-preview-img" alt="Selected attachment preview" style="max-width: 200px; max-height: 150px; border-radius: 8px; border: 1px solid var(--border-color);"></div><div class="form-group"><label for="report-attachment">Attachment</label><select id="report-attachment" class="form-input"></select></div><div class="form-group"><label for="report-reason">Reason</label><select id="report-reason" class="form-input"><option value="inappropriate">Inappropriate Content</option><option value="harassment">Harassment</option><option value="spam">Spam</option><option value="illegal">Illegal Content</option><option value="malware">Malware/Virus</option><option value="csam">Child Safety Concern</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-details">Additional Details (optional)</label><textarea id="report-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea></div><div class="form-group report-block-group" style="margin-top: 16px; padding: 12px; background: var(--bg-secondary); border-radius: 8px;"><label style="display: flex; align-items: center; gap: 8px; cursor: pointer;"><input type="checkbox" id="report-block-uploader" style="width: 18px; height: 18px;"><span>Request to block uploader from future uploads</span></label><p style="color: var(--text-muted); font-size: 12px; margin-top: 4px; margin-left: 26px;">Moderators will review this request. Use for repeat offenders.</p></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-report-btn">Submit Report</button></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                document.getElementById("report-attachment").addEventListener("change", () => this.updateReportPreview(modal));
            }
            const sel = document.getElementById("report-attachment");
            sel.innerHTML = "";
            (message.attachments || []).forEach((att, i) => {
                const opt = document.createElement("option");
                opt.value = String(i);
                opt.dataset.hash = String(att.hash || att.checksum || "");
                opt.dataset.url = String(att.url || "");
                opt.textContent = att.filename || `Attachment ${i + 1}`;
                sel.appendChild(opt);
            });
            if (preselectedAttachmentIndex !== null) sel.value = preselectedAttachmentIndex;
            modal.dataset.messageId = message.id; modal.dataset.authorId = message.author_id; modal.dataset.attachments = JSON.stringify(message.attachments);
            document.getElementById("report-reason").value = "inappropriate"; document.getElementById("report-details").value = ""; document.getElementById("report-block-uploader").checked = false;
            this.updateReportPreview(modal);
            document.getElementById("submit-report-btn").onclick = () => this.submitContentReport(modal, message);
            modal.classList.remove("hidden");
            // The "Report Attachment" context-menu action opens this dialog
            // appended to document.body, far from the message row that
            // triggered it. Focus used to stay on the trigger, so keyboard
            // users had to Tab through the whole app behind the overlay to
            // reach the form or its dismiss controls. Land focus on the
            // first real control as soon as the dialog opens.
            modal.querySelector("#report-attachment")?.focus?.();
        },

        updateReportPreview() {
            const sel = document.getElementById("report-attachment"), pre = document.getElementById("report-image-preview"), img = document.getElementById("report-preview-img");
            if (!sel || !pre || !img) return;
            const url = sel.options[sel.selectedIndex]?.dataset?.url;
            const safeUrl = this.safeImagePreviewUrl(url);
            if (safeUrl) {
                img.src = safeUrl;
                pre.style.display = "block";
            } else {
                // Drop any URL left on the element by a previous selection so a
                // hostile attachment can never keep a live off-site load going.
                img.removeAttribute("src");
                pre.style.display = "none";
            }
        },

        /**
         * Attachment URLs arrive with the message payload and are untrusted.
         * The extension-only check in isImageUrl() is not a scheme gate:
         * `javascript:...jpg`, `data:image/svg+xml,...png` and other hostile
         * schemes all contain an image extension and used to be assigned
         * straight to the <img src> sink. Resolve against the page origin and
         * allow only known image-safe schemes before assigning (the same gate
         * renderReadersList() uses for avatars below).
         */
        safeImagePreviewUrl(url) {
            if (!url || !this.isImageUrl(url)) return "";
            const trimmed = String(url).trim();
            // `sanitizeUrl` resolves with `new URL(...)`, which strips ASCII
            // control characters before parsing. A tab between the leading
            // slash and the host therefore turns the value into the off-site
            // authority "//evil.example/x.jpg" *after* the leading-separator
            // check below has already accepted it as a relative path. Reject
            // raw control characters so a hostile attachment cannot smuggle
            // an off-site image load past this gate (same rule as the message
            // URL gates).
            for (let i = 0; i < trimmed.length; i += 1) {
                const code = trimmed.charCodeAt(i);
                if (code <= 0x1F || code === 0x7F) return "";
            }
            // Protocol-relative (and its backslash spellings, which the URL
            // parser reads as slashes) inherits the page scheme and loads an
            // off-site host — the same tracking/referrer leak the message URL
            // gates reject. Refuse it here too.
            if (/^[/\\][/\\]/.test(trimmed)) return "";
            const resolved = sanitizeUrl(trimmed, ["http:", "https:", "blob:"]);
            if (!resolved || !/^(https?:|blob:)/i.test(resolved)) return "";
            return resolved;
        },

        isImageUrl(url) {
            if (!url) return false;
            return ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].some(ext => url.toLowerCase().includes(ext));
        },

        showReportImageModal(message, attachmentIndex) { this.showReportContentModal(message, attachmentIndex); },

        async submitContentReport(modal, message) {
            const idx = parseInt(document.getElementById("report-attachment").value, 10), reason = document.getElementById("report-reason").value, det = document.getElementById("report-details").value.trim(), block = document.getElementById("report-block-uploader").checked;
            // dataset.attachments is serialized by showReportContentModal; a
            // truncated or missing value used to throw here, outside the try
            // below, so the click produced no toast and no reset at all.
            let atts = [];
            try {
                const parsed = JSON.parse(modal.dataset.attachments || "[]");
                if (Array.isArray(parsed)) atts = parsed;
            } catch {
                // A truncated dataset must not abort the submit before the
                // toast/disabled-button handling below runs.
            }
            const att = atts[idx];
            if (!att) { window.showToast("Please select an attachment to report", "error"); return; }
            // The server requires hash_value >= 16 chars; the old 10-char
            // "URL_REPORT" fallback always 422'd. This constant keeps the
            // same intent ("no content hash available for this URL") in a
            // length the schema accepts.
            const hash = att.hash || att.checksum || "URL_REPORT_NO_HASH", btn = document.getElementById("submit-report-btn");
            btn.disabled = true; btn.textContent = "Submitting...";
            try {
                const r = await window.PlexiAPI?.reportContentHash(hash, reason, det || null, { uploaderId: message.author_id, messageId: message.id, attachmentUrl: att.url, blockUploader: block });
                if (r?.error) window.showToast("Failed to submit report: " + r.error.message, "error");
                else { window.showToast("Report submitted successfully.", "success"); modal.classList.add("hidden"); }
            } catch { window.showToast("Failed to submit report", "error"); } finally { btn.disabled = false; btn.textContent = "Submit Report"; }
        },

        showReadersList(message) {
            if (!message || !message.read_by || message.read_by.length === 0) return;
            let modal = document.getElementById('readers-modal');
            if (!modal) {
                modal = document.createElement('div'); modal.id = 'readers-modal'; modal.className = 'modal readers-modal';
                modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header modal-header-has-close">
                        <h2>Message Read By</h2>
                        <button class="close-btn" data-close aria-label="Close message readers dialog" title="Close message readers dialog">&times;</button>
                    </div>
                    <div class="readers-list" id="readers-list-content" tabindex="0" role="region" aria-label="Message readers"></div>
                </div>`;
                document.body.appendChild(modal);
                modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('readers-modal'));
                modal.querySelector('[data-close]').addEventListener('click', () => closeModal('readers-modal'));
            }

            modal.dataset.messageId = message.id;
            this.renderReadersList(message.read_by);
            openModal('readers-modal');
        },

        renderReadersList(readers) {
            const listContent = document.getElementById('readers-list-content');
            if (!listContent) return;

            const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
            const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? ''));
            const safeUrl = typeof sanitizeUrl === 'function' ? sanitizeUrl : (typeof window.sanitizeUrl === 'function' ? window.sanitizeUrl : (v) => String(v ?? ''));
            setSafeInnerHtml(listContent, `
            <div class="reader-section-header">Readers (${readers.length})</div>
            ${readers.map(u => {
                const uid = escAttr(String(u.id || u.user_id || ''));
                const avatarColor = getAvatarColor(u.id || u.user_id);
                const username = String(u.username || '');
                const initials = escHtml(username.charAt(0).toUpperCase() || '?');
                const rawAvatar = String(u.avatar_url || '');
                const sanitized = rawAvatar ? safeUrl(rawAvatar, ['http:', 'https:', 'blob:']) : '';
                // Only allow http/https/blob for avatars; reject javascript:/data: except image
                const allowed = sanitized && /^(https?:|blob:)/i.test(sanitized) ? sanitized : '';
                const safeAlt = escAttr(username);
                const avatarHtml = allowed ?
                    `<img src="${escAttr(allowed)}" alt="${safeAlt}">` :
                    `<span class="avatar-initials">${initials}</span>`;

                return `
                    <div class="reader-item" data-user-id="${uid}" role="button" tabindex="0" aria-label="View profile of ${escAttr(username)}">
                        <div class="reader-avatar" style="background: ${avatarColor}">
                            ${avatarHtml}
                        </div>
                        <span class="reader-name">${escHtml(username)}</span>
                    </div>`;
            }).join('')}
        `);

            // Add click handlers for profiles
            listContent.querySelectorAll('.reader-item').forEach(item => {
                item.addEventListener('click', () => {
                    const userId = item.dataset.userId;
                    const reader = readers.find(r => String(r.id || r.user_id) === userId);
                    if (reader && typeof window.showMemberProfile === 'function') {
                        window.showMemberProfile({
                            user_id: userId,
                            id: userId,
                            username: reader.username,
                            avatar_url: reader.avatar_url
                        });
                    }
                });
                item.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        item.click();
                    }
                });
            });
        },

        updateReadersList(message) {
            const modal = document.getElementById('readers-modal');
            if (!modal || modal.classList.contains('hidden')) return;

            if (String(modal.dataset.messageId) === String(message.id)) {
                if (message.read_by) {
                    this.renderReadersList(message.read_by);
                }
            }
        }
    };
})();
