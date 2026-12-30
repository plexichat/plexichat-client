/**
 * Message State Module
 * Handles API calls, IndexDB caching, and real-time state updates.
 */

import { retryWhenTransient } from '../../api/retry.js';
import { setSafeInnerHtml } from './message-sanitize.js';
import { invalidateReactionAggregate } from './reaction-aggregate.js';
import { invalidateReaderSignature } from './reader-signature.js';

/**
 * Service-generated event (join, leave, rename). These carry author_id 0 and
 * are not attributable to a user, so they must not count as unread activity
 * or trigger DM/notification side effects.
 * @param {Object} message
 */
function isSystemEvent(message) {
    if (!message) return false;
    if (message.metadata?.system === true) return true;
    if (String(message.message_type || '').toLowerCase() === 'system') return true;
    return String(message.author_id) === '0';
}

// Gateway/REST payload fields (channel_id, user_id, author_id, ...) are used
// as keys on plain-object state maps (AppState.messages / unreadCounts /
// typingUsers).  A compromised or malicious peer can send the special object
// keys below: indexing AppState.typingUsers with "__proto__" resolves to
// Object.prototype, so writing/deleting a nested property mutates every
// object in the realm (e.g. `delete Object.prototype.toString`, or planting
// `Object.prototype.isAdmin`).  "constructor" / "prototype" cause the same
// inherited-key confusion and make lookups call Object.prototype methods,
// throwing TypeErrors inside gateway handlers.  Real ids are numeric or
// UUID-like strings, so rejecting these three keys loses no valid traffic.
const UNSAFE_STATE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
function isSafeStateKey(value) {
    return value !== null && value !== undefined && !UNSAFE_STATE_KEYS.has(String(value));
}

// TYPING_START frames carry a caller-supplied user_id. The per-channel typing
// map (AppState.typingUsers[channelId]) used to accept an unlimited number of
// distinct actors, and every insert installed a fresh 7s setTimeout. A hostile
// or compromised gateway could stream thousands of unique user_ids for the
// active channel inside one timeout window, growing the map and the live timer
// set without bound until the tab ran out of memory. Cap the number of actors
// admitted per channel; once full, admitting a brand-new actor first evicts the
// stalest existing one (and cancels its timer) so the map and timer count stay
// bounded. Re-presenting an already-typing actor never evicts anything.
const MAX_TYPING_USERS_PER_CHANNEL = 100;
function evictOldestTypingActor(channelTyping) {
    let oldestKey = null;
    let oldestTs = Infinity;
    for (const key of Object.keys(channelTyping)) {
        const entry = channelTyping[key];
        const ts = (entry && Number.isFinite(entry.timestamp)) ? entry.timestamp : 0;
        if (ts < oldestTs) {
            oldestTs = ts;
            oldestKey = key;
        }
    }
    if (oldestKey === null) return;
    const stale = channelTyping[oldestKey];
    if (stale && stale.timeoutId) clearTimeout(stale.timeoutId);
    delete channelTyping[oldestKey];
}

/**
 * Identity of the account currently owning the in-memory message caches. All
 * of the maps below (AppState.messages, messagesFetchedAt, _inflight,
 * _isLoading, _presenceMemo) are keyed by channel id or author id alone. Two
 * accounts can share a channel, and a same-tab account switch does not reload
 * this module, so without an explicit scope check user A's message bodies,
 * per-channel fetch timings and in-flight response promises would be handed to
 * user B under the same channel id.
 */
function currentMessageAccountScope() {
    try {
        const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
        const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
        return id == null ? '' : String(id);
    } catch {
        return '';
    }
}

window.MessageState = window.MessageState || (function() {
    return {
        messagesFetchedAt: {},
        MESSAGES_CACHE_TTL_MS: 120000,

        // Last account observed by this module. ``null`` means "not yet seen".
        _accountScope: null,

        // In-flight DELETE keys (account scope + channel + message id). A
        // repeated delete click while the first request is pending must not
        // issue the same DELETE twice. Keys carry the account scope so a
        // same-tab account switch cannot inherit another account's guard.
        _deleting: new Set(),

        // In-flight PATCH keys (account scope + channel + message id). The
        // composer has a send guard, but a channel row, a thread row and a
        // re-render can all reach editMessage directly; collapse them while
        // one PATCH is pending so a retry cannot apply the same edit twice.
        _editing: new Set(),

        // In-flight reaction-toggle keys (account scope + channel + message id
        // + emoji). A rapid double-click on a reaction chip flips `me`
        // optimistically between clicks, so without a guard the pair issues two
        // opposite PUT/DELETE requests that race the server and desync the
        // chip. Keys carry the account scope so a same-tab account switch
        // cannot inherit another account's guard.
        _reacting: new Set(),

        // In-flight poll-vote keys (account scope + message id + poll id +
        // option ids). The UI guard in messages.js is a boolean local to one
        // rendered row and is reset on every re-render, so two callers (e.g. a
        // channel row and a thread row for the same message, or a click racing
        // a POLL_UPDATE repaint) can still POST/PUT the same vote twice and
        // leave the tally stale. Keys carry the account scope so a same-tab
        // account switch cannot inherit another account's guard.
        _voting: new Set(),

        /**
         * Drop every channel-keyed in-memory cache when the signed-in account
         * changes. Called at the start of each public message-loading entry
         * point so a switch is reconciled before any stale data is painted or
         * any per-channel request memo is consulted.
         * @returns {string} the now-current account scope
         */
        _syncAccountScope() {
            const scope = currentMessageAccountScope();
            if (scope === this._accountScope) return scope;
            this._accountScope = scope;
            const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
            if (state && state.messages) state.messages = {};
            this.messagesFetchedAt = {};
            this._inflight = {};
            this._isLoading = {};
            // A different account must not inherit per-channel scroll offsets
            // captured while the previous account was signed in.
            this._scrollPositions = {};
            this._activeChannelId = null;
            this._pendingScrollRestore = null;
            // A pending delete guard belongs to the previous account; do not
            // let the new account inherit it under an identical message id.
            this._deleting.clear();
            // Pending edits belong to the previous account too.
            this._editing.clear();
            // Same for in-flight reaction toggles: a late release from the old
            // account must not suppress the new account's toggle, nor vice
            // versa.
            this._reacting.clear();
            // Pending poll votes belong to the previous account too; a late
            // release must not suppress the new account's vote, nor vice versa.
            this._voting.clear();
            if (this._presenceMemo) this._presenceMemo.clear();
            return scope;
        },

        setCacheTTL(ttlMs) {
            this.MESSAGES_CACHE_TTL_MS = ttlMs;
        },

        // Presence is resolved once per rendered row on every repaint. Without
        // a memo each author paid a linear find over relationships AND members,
        // so a 200-row channel did 200 full scans even when nothing moved. The
        // memo is bounded and cleared by the gateway dispatch layer whenever a
        // frame can change presence (and by the in-place dot refresh below).
        PRESENCE_MEMO_MAX: 512,
        _presenceMemo: null,

        invalidatePresenceMemo(authorId = null) {
            if (!this._presenceMemo) return;
            if (authorId === null || authorId === undefined) {
                this._presenceMemo.clear();
                return;
            }
            this._presenceMemo.delete(String(authorId));
        },

        getAuthorPresence(authorId) {
            const authorIdStr = String(authorId);
            if (!this._presenceMemo) this._presenceMemo = new Map();
            const cached = this._presenceMemo.get(authorIdStr);
            if (cached !== undefined) return cached;

            let status;
            if (authorIdStr === String(AppState.currentUser?.id || AppState.currentUser?.user_id)) {
                status = "online";
            } else {
                const rel = AppState.relationships?.find(r => String(r.user_id) === authorIdStr);
                status = rel?.presence?.status;
                if (!status && AppState.currentServer?.id) {
                    const members = AppState.members?.[AppState.currentServer.id] || [];
                    const member = members.find(m => String(m.user_id || m.id) === authorIdStr);
                    status = member?.presence?.status;
                }
                if (!status) status = "offline";
            }
            const max = Number(this.PRESENCE_MEMO_MAX) > 0 ? Number(this.PRESENCE_MEMO_MAX) : 512;
            if (this._presenceMemo.size >= max) {
                const oldest = this._presenceMemo.keys().next().value;
                if (oldest !== undefined) this._presenceMemo.delete(oldest);
            }
            this._presenceMemo.set(authorIdStr, status);
            return status;
        },

        _isLoading: {},
        _inflight: {},

        // Monotonic token for the most recent loadMessages() request. Rapid
        // channel switches start several loads concurrently; without this
        // guard the slowest channel's late network response paints its rows
        // into the shared #messages-list after the user has already moved on,
        // showing the wrong channel's content. Only the newest load may paint.
        _loadGeneration: 0,

        // Per-account, per-channel scroll offsets. A channel switch repaints
        // the single shared #messages-list, so the reader's place in the
        // outgoing channel is captured before the swap and replayed when that
        // channel is opened again. Keyed by account scope first and wiped on
        // account switch (see _syncAccountScope) so one account can never
        // inherit another account's offset for a channel id they both use.
        _scrollPositions: {},
        // Channel owning the list's current paint. Set when a load paints,
        // not when it starts: a superseded load never painted, so it owns no
        // scroll position and must not have one recorded for it.
        _activeChannelId: null,
        // Restore queued by the last paint but not yet seen in the DOM:
        // { channelId, from, target }. The scroll callback applies on the
        // next frame, so until it lands the container still shows `from` --
        // the OUTGOING channel's offset. `target` is what this channel will
        // actually show (null = pin to bottom).
        _pendingScrollRestore: null,

        _currentListContainer() {
            const list = (typeof document !== 'undefined') && document.getElementById('messages-list');
            return list ? (list.closest?.('.messages-container') || list.parentElement || null) : null;
        },

        // Remember the outgoing channel's scrollTop before a new channel
        // repaints the shared list. No DOM read when there is nothing to save.
        _captureActiveScroll(scope) {
            const outgoing = this._activeChannelId;
            if (!outgoing) return;
            const container = this._currentListContainer();
            if (!container) return;
            const perAccount = this._scrollPositions[scope]
                || (this._scrollPositions[scope] = Object.create(null));
            let top = Math.max(0, Number(container.scrollTop) || 0);
            // The outgoing channel's restore may still be queued for the next
            // frame. While the DOM shows exactly the offset that restore will
            // replace, that offset belongs to the PREVIOUS channel: record the
            // queued target instead, or a switch in the same frame would
            // overwrite this channel's saved position with a foreign one.
            const pending = this._pendingScrollRestore;
            if (pending && pending.channelId === outgoing && top === pending.from) {
                if (pending.target === null) {
                    // A bottom pin has no stable pixel offset to replay.
                    delete perAccount[outgoing];
                    return;
                }
                top = Math.max(0, Number(pending.target) || 0);
            }
            perAccount[outgoing] = top;
        },

        // Saved offset for this channel in this account, or null when the
        // channel has never been visited here (caller then pins to bottom).
        _scrollTargetFor(scope, channelId) {
            const perAccount = this._scrollPositions[scope];
            if (!perAccount || !Object.prototype.hasOwnProperty.call(perAccount, channelId)) return null;
            // The saved offset is already a number (see _captureActiveScroll);
            // channelId is only the lookup key, so no snowflake is coerced.
            const value = perAccount[channelId];
            return Number.isFinite(value) ? Math.max(0, value) : null;
        },

        // Fetch messages from the network and store them in memory + IndexedDB.
        // Deduped per-channel so a hover prefetch and a click share one request
        // (returns the same promise instead of firing two API calls).
        async _fetchAndStore(channelId) {
            const scopeAtStart = this._syncAccountScope();
            const cid = String(channelId);
            if (this._inflight[cid]) return this._inflight[cid];

            const p = (async () => {
                const result = await PlexiAPI.getMessages(cid, 50);
                if (result && result.error) return null;
                // The account may have changed while this GET was in flight.
                // Never land user A's response in user B's in-memory or
                // IndexedDB (per-user namespaced) message cache.
                if (currentMessageAccountScope() !== scopeAtStart) return null;
                let messages = Array.isArray(result) ? result : [];
                // Server responses are plaintext; this only touches ENC:3:
                // ratchet envelopes so a ciphertext blob is never rendered as
                // if it were text. It is a no-op for normal traffic.
                if (typeof window.decryptChannelMessageContent === 'function') {
                    messages = await Promise.all(
                        messages.map((m) => window.decryptChannelMessageContent(cid, m)),
                    );
                }
                messages.sort((a, b) => a.created_at - b.created_at);

                AppState.messages[cid] = messages;
                this.messagesFetchedAt[cid] = Date.now();

                if (typeof window.clearChannelMessages === 'function') {
                    await window.clearChannelMessages(cid);
                }
                if (typeof cacheMessages === 'function') {
                    await cacheMessages(cid, messages);
                }
                return messages;
            })();

            this._inflight[cid] = p;
            try {
                return await p;
            } finally {
                delete this._inflight[cid];
            }
        },

        async loadMessages(channelId, renderCallback, scrollCallback) {
            // Reconcile before the instant-paint step below: a stale in-memory
            // copy from the previous account must never be rendered.
            const scopeAtStart = this._syncAccountScope();
            const cid = String(channelId);
            // Claim the newest load. A rapid channel switch supersedes any
            // earlier in-flight load; the older one must not paint once it
            // settles, or the shared list ends up on the wrong channel. Also
            // pin the account scope so a same-tab account switch that lands
            // without a fresh load cannot let an old response repaint.
            const generation = ++this._loadGeneration;
            const isCurrent = () =>
                generation === this._loadGeneration &&
                currentMessageAccountScope() === scopeAtStart;

            // Capture where the reader was in the channel currently painted in
            // the shared list before this load replaces it, and remember the
            // offset to replay for the channel being opened. This is the newest
            // load (we just claimed its generation), so it is the one that
            // will own the list; older loads never reach this point late.
            this._captureActiveScroll(scopeAtStart);
            const scrollTarget = this._scrollTargetFor(scopeAtStart, cid);
            // The first paint of this load can mount the virtual window
            // directly at the restore target. Without it the window is built
            // from the outgoing channel's offset and rebuilt once the restore
            // scroll lands, doubling the row work on every distant switch.
            let restoreTargetPending = true;
            // A paint is view work: a render bug (or a rejected async paint)
            // must not abort the load or escape as an unhandled rejection.
            // Report it in place with the same retryable state as a failed
            // fetch, and keep the network result in memory so a retry can
            // repaint it.
            const paint = (force) => {
                const target = restoreTargetPending ? scrollTarget : undefined;
                restoreTargetPending = false;
                try {
                    const result = renderCallback(cid, force, target);
                    if (result && typeof result.catch === 'function') {
                        // A late rejection from a superseded load must not
                        // paint its error over the channel now on screen.
                        result.catch((err) => {
                            if (isCurrent()) this._paintMessagesError(cid, renderCallback, scrollCallback, err);
                        });
                    }
                    return true;
                } catch (err) {
                    this._paintMessagesError(cid, renderCallback, scrollCallback, err);
                    return false;
                }
            };
            const applyScroll = () => {
                // Claim the list only now that this load actually paints, and
                // remember which offset the queued restore is about to
                // replace so the next capture can tell them apart.
                const container = this._currentListContainer();
                this._pendingScrollRestore = {
                    channelId: cid,
                    from: container ? Math.max(0, Number(container.scrollTop) || 0) : 0,
                    target: scrollTarget,
                };
                this._activeChannelId = cid;
                if (typeof scrollCallback === 'function') {
                    scrollCallback(scrollTarget === null ? true : scrollTarget);
                }
            };

            // 1) Instant paint. Prefer the in-memory copy warmed by prefetch, then
            //    fall back to the IndexedDB cache. This makes channel switches feel
            //    instant even while the fresh network fetch is still in flight.
            const list = (typeof document !== 'undefined') && document.getElementById('messages-list');
            if ((AppState.messages[cid] || []).length > 0) {
                if (isCurrent() && paint(false)) {
                    this._setupScrollBack(cid);
                    applyScroll();
                }
            } else {
                // Nothing in memory: paint the skeleton BEFORE awaiting the
                // cache. The IndexedDB read is async, and leaving the outgoing
                // channel's rows on screen under the newly selected channel
                // flashes the wrong conversation until it resolves. A cache
                // hit repaints over the skeleton below. The shimmer is purely
                // visual, so mark the shared list busy for assistive tech
                // until the network fetch settles.
                if (isCurrent() && list) {
                    list.setAttribute?.('aria-busy', 'true');
                    if (typeof renderSkeletonMessages === 'function') {
                        setSafeInnerHtml(list, renderSkeletonMessages(8));
                    }
                }
                if (typeof getCachedMessages === 'function') {
                    // A rejected cache read (blocked/closed IndexedDB) is not
                    // fatal: the network fetch below can still paint the
                    // conversation, so degrade to "no cache" instead of
                    // rejecting the whole channel open.
                    let cached = [];
                    try {
                        cached = await getCachedMessages(cid);
                    } catch (err) {
                        console.warn('Message cache read failed:', err);
                    }
                    if (Array.isArray(cached) && cached.length > 0) {
                        AppState.messages[cid] = cached;
                        if (isCurrent() && paint(false)) {
                            this._setupScrollBack(cid);
                            applyScroll();
                        }
                    }
                }
            }

            // 2) Always revalidate from the network (deduped with any in-flight
            //    prefetch). Cache stays on screen if the fetch fails.
            const messages = await this._fetchAndStore(cid);
            // A newer channel switch landed while this GET was in flight. Drop
            // its result and leave the busy flag to the load that now owns the
            // shared list.
            if (!isCurrent()) return;
            if (list) list.setAttribute?.('aria-busy', 'false');
            if (messages === null) {
                // A failed fetch used to return here silently. With nothing
                // cached the shimmering skeleton stayed on screen forever:
                // no reason, no retry, and the list read as if it were still
                // loading. Announce the failure and offer a retry in place,
                // reusing the same empty-state + retry pattern as the pinned
                // list and thread panel. Already-painted cache stays as-is.
                const hasPaintedContent = (AppState.messages[cid] || []).length > 0;
                if (!hasPaintedContent && list) {
                    this._paintMessagesError(cid, renderCallback, scrollCallback);
                }
                return;
            }

            if (!paint(true)) return;
            applyScroll();
            this._setupScrollBack(cid);
        },

        /**
         * Paint the in-place retry state for a failed message view (fetch or
         * render). The Retry control can never be stranded disabled: a retry
         * that fails again rebuilds this state and moves focus to the fresh
         * button. The error itself is logged, never rendered.
         */
        _paintMessagesError(channelId, renderCallback, scrollCallback, error = null) {
            if (error) console.error('Message render failed:', error);
            const list = (typeof document !== 'undefined') && document.getElementById('messages-list');
            if (!list) return;
            list.setAttribute?.('aria-busy', 'false');
            setSafeInnerHtml(list,
                '<div class="empty-state messages-load-error" role="alert">'
                + '<p>Could not load messages.</p>'
                + '<button type="button" class="btn btn-secondary messages-load-retry" aria-label="Retry loading messages">Retry</button>'
                + '</div>');
            list.querySelector('.messages-load-retry')?.addEventListener('click', async (event) => {
                const retry = event.currentTarget;
                // Re-entry guard: a double click must not start two loads.
                if (retry.dataset.retrying === 'true') return;
                retry.dataset.retrying = 'true';
                retry.disabled = true;
                retry.setAttribute('aria-busy', 'true');
                try {
                    await this.loadMessages(channelId, renderCallback, scrollCallback);
                } catch (err) {
                    // loadMessages is defensive, but a retry must never leave
                    // the clicked control disabled if something still escapes.
                    console.error('Message reload failed:', err);
                    this._paintMessagesError(channelId, renderCallback, scrollCallback, err);
                }
                // A repeated failure rebuilds the state, detaching the clicked
                // control: move focus to the fresh Retry so a keyboard user is
                // not dropped to <body>. On success the messages render and no
                // retry remains, so hand focus to the conversation.
                const again = list.querySelector('.messages-load-retry');
                if (again && typeof again.focus === 'function') {
                    again.focus();
                    return;
                }
                const target = document.getElementById('message-input') || list;
                if (target && typeof target.focus === 'function') {
                    if (target === list && !target.hasAttribute('tabindex')) {
                        target.setAttribute('tabindex', '-1');
                    }
                    target.focus();
                }
            });
        },

        // Speculative prefetch: warm the in-memory + IndexedDB cache on hover so
        // that a subsequent click renders instantly from cache (see loadMessages).
        async prefetchMessages(channelId) {
            if (!channelId) return;
            this._syncAccountScope();
            const cid = String(channelId);
            if (this._inflight[cid]) return;
            const now = Date.now();
            const lastFetch = this.messagesFetchedAt[cid] || 0;
            if (now - lastFetch < this.MESSAGES_CACHE_TTL_MS) return;
            if ((AppState.messages[cid] || []).length > 0) return;

            try {
                await this._fetchAndStore(cid);
            } catch {
                // Prefetch failures are non-fatal; the real load on click will retry.
            }
        },

        _setupScrollBack(channelId) {
            if (window.MessageScroller) {
                const list = document.getElementById("messages-list");
                if (list) {
                    window.MessageScroller.setupScrollListener(list, (container) => this.loadMoreMessages(channelId, container));
                }
            }
        },

        async loadMoreMessages(channelId, container) {
            this._syncAccountScope();
            if (this._isLoadingMore && this._isLoadingMore[channelId]) return;
            if (!this._isLoadingMore) this._isLoadingMore = {};
            
            const messages = AppState.messages[channelId] || [];
            if (messages.length === 0) return;

            const firstMsgId = messages[0].id;
            this._isLoadingMore[channelId] = true;

            try {
                // Fetch 50 messages before the oldest one we have
                const result = await PlexiAPI.getMessages(channelId, 50, firstMsgId);
                if (result.error || !Array.isArray(result) || result.length === 0) {
                    this._isLoadingMore[channelId] = false;
                    return;
                }

                const olderMessages = result;
                olderMessages.sort((a, b) => a.created_at - b.created_at);

                // A re-render rebuilds #messages-list from scratch, destroying the
                // node the reader had focused. Capture it before the paint so
                // keyboard/screen-reader users keep their place after older
                // messages are prepended.
                const list = document.getElementById("messages-list");
                const active = document.activeElement;
                const focusedRow = active && list && typeof list.contains === 'function' && list.contains(active)
                    ? active : null;
                const focusedMsgId = focusedRow
                    ? (focusedRow.dataset?.messageId
                        || (typeof focusedRow.closest === 'function'
                            ? focusedRow.closest('.message')?.dataset?.messageId
                            : null))
                    : null;
                const firstNewId = olderMessages[0]?.id;
                const findRow = (id) => {
                    if (id == null || !list || typeof list.querySelectorAll !== 'function') return null;
                    const rows = list.querySelectorAll('.message');
                    for (const row of rows) {
                        if (String(row.dataset?.messageId) === String(id)) return row;
                    }
                    return null;
                };

                // Merge and update state
                const combined = [...olderMessages, ...messages];
                AppState.messages[channelId] = combined;

                // Maintain scroll position
                const scrollHeightBefore = container.scrollHeight;
                const scrollTopBefore = container.scrollTop;
                
                // We need to re-render without scrolling to bottom
                if (typeof window.renderMessages === 'function') {
                    window.renderMessages(channelId);

                    // Adjust scroll to stay anchored on the same message.
                    //
                    // Two bugs lived here. The old expression used the growth
                    // delta as an absolute scrollTop, which is only correct
                    // when scrollTopBefore happened to be 0. And it read
                    // scrollHeight inside a single requestAnimationFrame, while
                    // renderMessages is throttled (RENDER_THROTTLE_MS) and often
                    // had not painted yet -- so the delta was 0 and the list
                    // jumped to the very top, losing the user's place.
                    //
                    // Wait (bounded) for the list to actually grow, then apply
                    // the correct anchor: old position + height delta.
                    const MAX_ANCHOR_FRAMES = 30; // ~500ms, covers the render throttle
                    let frames = 0;
                    const applyAnchor = () => {
                        const grew = container.scrollHeight > scrollHeightBefore;
                        if (grew || frames >= MAX_ANCHOR_FRAMES) {
                            container.scrollTop =
                                scrollTopBefore + (container.scrollHeight - scrollHeightBefore);

                            // Move focus back into the freshly built list. Keep the
                            // reader on the same message when possible; if the
                            // trigger was not a row (e.g. the Load-older button),
                            // land on the first newly loaded message instead.
                            // preventScroll preserves the anchor applied above.
                            if (focusedRow) {
                                const target = findRow(focusedMsgId) || findRow(firstNewId);
                                if (target && typeof target.focus === 'function') {
                                    if (typeof target.hasAttribute === 'function' && !target.hasAttribute('tabindex')) {
                                        target.setAttribute?.('tabindex', '-1');
                                    }
                                    target.focus({ preventScroll: true });
                                }
                            }
                            return;
                        }
                        frames += 1;
                        requestAnimationFrame(applyAnchor);
                    };
                    requestAnimationFrame(applyAnchor);
                }
            } catch (err) {
                console.warn('Failed to load older messages:', err);
            } finally {
                this._isLoadingMore[channelId] = false;
            }
        },

        async sendMessage(content, replyToId = null, attachments = null, embeds = null, poll = null) {
            if (!AppState.currentChannel) return null;
            if (typeof window.stopTypingIndicator === 'function') window.stopTypingIndicator();
            // Pin the destination before the first await, as editMessage and
            // deleteMessage below already do. The user can switch channels
            // while this send is in flight; re-reading AppState.currentChannel
            // at resolution time attributed the result (and handleNewMessage's
            // filing/rendering) to the NEW channel when the server result
            // omitted channel_id, and threw outright if the channel was gone.
            const sendChannelId = AppState.currentChannel.id;
            // Pin the account too: a same-tab account switch reuses this
            // module while the POST is in flight, so the result belongs to the
            // session that issued it. Handing it to handleNewMessage would file
            // the previous account's message into the new account's state, and
            // the composer's settle would clear the new account's draft for the
            // same channel id.
            const sendAccountScope = currentMessageAccountScope();

            let result;
            try {
                result = await PlexiAPI.sendMessage(sendChannelId, content, replyToId, attachments, embeds, poll);
            } catch (err) {
                // The account changed while the request was in flight: the
                // failure (and its toast) belongs to the previous session.
                if (currentMessageAccountScope() !== sendAccountScope) return null;
                // A transport failure rejects instead of resolving to an {error}
                // envelope. The rejection used to escape every caller's `sent ===
                // null` guard: no path-specific error was announced (only the
                // generic global handler, when installed) and the send looked
                // like it vanished. Mirror the refused-send path: announce an
                // assertive error toast and return the same null sentinel so the
                // composer keeps the draft and the user can retry.
                if (typeof window.showToast === 'function') {
                    window.showToast("Failed to send message: " + (err?.message || 'network error'), "error");
                }
                return null;
            }
            // The account changed while the POST was in flight: neither the
            // success handoff nor the error toast may run in the new account.
            if (currentMessageAccountScope() !== sendAccountScope) return null;
            if (result.error) {
                if (typeof showToast === 'function') window.showToast("Failed to send message: " + result.error.message, "error");
                // Explicit failure signal. Resolving with no value made a
                // failed send indistinguishable from a successful one, so
                // callers cleared the composer's draft and attachments even
                // though the message never reached the server.
                return null;
            }

            if (result && result.id) {
                result.channel_id = result.channel_id || sendChannelId;
                result._isOwnMessage = true;
                if (typeof window.handleNewMessage === 'function') window.handleNewMessage(result);
            }
            // Only clear the reply this send consumed, and only while it is
            // still the current one: after a mid-flight channel switch the
            // reply target may belong to the new channel (or a fresh reply
            // started in this one), and clearing it would silently drop it.
            const replyUnchanged = replyToId == null
                ? !AppState.replyingTo
                : String(AppState.replyingTo?.id ?? '') === String(replyToId);
            if (replyUnchanged
                && String(AppState.currentChannel?.id) === String(sendChannelId)
                && typeof window.clearReplyTo === 'function') window.clearReplyTo();
            return result;
        },

        async editMessage(messageId, content) {
            if (!AppState.currentChannel) return null;
            const channelId = AppState.currentChannel.id;
            const editKey = `${currentMessageAccountScope()}|${channelId}|${messageId}`;
            // Collapse a second edit of the same message while the first PATCH
            // is pending (two rendered rows or a submit racing a repaint).
            if (this._editing.has(editKey)) return null;
            this._editing.add(editKey);
            try {
                // Optimistic-concurrency token from the RENDERED message: the
                // server rejects the edit (409 EDIT_CONFLICT) when someone else
                // modified it since we last saw it.
                const rendered = (AppState.messages[channelId] || [])
                    .find((m) => String(m.id) === String(messageId));
                const expectedEditedAt = rendered
                    ? (rendered.edited_at ?? rendered.created_at ?? null)
                    : null;
                const result = await PlexiAPI.editMessage(channelId, messageId, content, expectedEditedAt);
                if (result.error) {
                    const err = (result.error && typeof result.error === 'object')
                        ? result.error : { message: String(result.error) };
                    const code = String(err.code ?? err.reason ?? '').toUpperCase();
                    const detail = String(err.message ?? '');
                    const status = Number(result.status ?? err.status ?? err.code ?? 0);
                    let toastMessage;
                    if (status === 409 || code.includes('EDIT_CONFLICT') ||
                        /conflict|modified since|changed since|out of date|stale/i.test(detail)) {
                        toastMessage = "This message changed while you were editing it. Copy your text, reload the message, and try again.";
                        // The 409 body reports the CAS token the server holds
                        // now. Keep it on the rendered message so a deliberate
                        // retry is not guaranteed to conflict again, and hand
                        // the conflict to the composer, which offers Retry /
                        // Copy text while keeping the draft. The toast stays
                        // the fallback when the edit was already torn down
                        // (e.g. the channel switched while this PATCH was in
                        // flight) and no UI takes the notice over.
                        const actualEditedAt = err.actual_edited_at ?? null;
                        if (rendered && actualEditedAt != null) {
                            rendered.edited_at = actualEditedAt;
                        }
                        const handled = typeof window.showEditConflict === 'function' &&
                            window.showEditConflict({
                                messageId: String(messageId),
                                channelId,
                                actualEditedAt,
                            }) === true;
                        if (handled) return null;
                    } else if (code.includes('EDIT_WINDOW') || code.includes('EDIT_EXPIRED') ||
                        code.includes('TOO_LATE') ||
                        /edit (window|time).*(expired|passed)|too late to edit|no longer be edited/i.test(detail)) {
                        toastMessage = "This message can no longer be edited — the edit window has passed.";
                    } else {
                        toastMessage = "Failed to edit message: " + detail;
                    }
                    if (typeof showToast === 'function') window.showToast(toastMessage, "error");
                    return null;
                }
                if (result && result.id) {
                    // Pin the channel the PATCH was issued for: a response
                    // that lands after a channel switch must still update A's
                    // message state, and the shared handler keys off
                    // channel_id (it drops the update when the server omits
                    // it).
                    if (typeof window.handleMessageUpdate === 'function') {
                        window.handleMessageUpdate({ ...result, channel_id: channelId });
                    }
                }
                // cancelEdit tears down state + indicator DOM + focus, so a
                // successful save restores focus to the message row too. Pass
                // the edit's identity: when the user switched channels (or
                // started another edit) while the PATCH was in flight, the
                // composer now belongs to that new context, and the old
                // response must not clear its draft or edit state.
                const editCancelled = typeof window.cancelEdit === 'function'
                    ? window.cancelEdit({ messageId: String(messageId), channelId }) === true
                    : false;
                if (editCancelled && typeof showToast === 'function') window.showToast("Message edited", "success");
                return result;
            } catch (err) {
                // A thrown PATCH (transport failure, aborted request, or a
                // throwing API stub) never reaches the resolved-{error} branch
                // above. The composer has no catch around editMessage, so the
                // user got no announcement and the in-flight edit looked lost.
                // Surface an assertive error like a refused save and resolve
                // null: the composer keeps the buffer and its idle state so
                // the edit can be retried, and the guard below is released.
                const detail = err && err.message ? err.message : "network error";
                if (typeof showToast === 'function') window.showToast("Failed to edit message: " + detail, "error");
                return null;
            } finally {
                this._editing.delete(editKey);
            }
        },

        async deleteMessage(messageId, handlers) {
            if (!AppState.currentChannel) return;
            const msgIdStr = String(messageId);
            const channelId = AppState.currentChannel.id;
            // Collapse repeat clicks on the same message while its DELETE is
            // pending. The key includes the account scope so a same-tab account
            // switch cannot suppress the new account's delete of the same id.
            const deleteKey = `${currentMessageAccountScope()}|${channelId}|${msgIdStr}`;
            if (this._deleting.has(deleteKey)) return;
            if (!confirm("Delete this message?")) return;
            this._deleting.add(deleteKey);
            // The guard above already collapses repeat clicks, but it is
            // invisible: a slow DELETE looked like a no-op, so the row now
            // stays on screen with a pending state until the request settles.
            const pending = typeof handlers?.onMessageDeletePending === 'function'
                ? handlers.onMessageDeletePending
                : null;
            if (pending) pending({ id: msgIdStr, channel_id: channelId, pending: true });
            try {
                const result = await PlexiAPI.deleteMessage(channelId, msgIdStr);
                if (result?.error) {
                    if (typeof showToast === 'function') window.showToast("Failed to delete message: " + result.error.message, "error");
                    return;
                }
                this.handleMessageDelete({ id: msgIdStr, channel_id: channelId }, handlers);
                if (typeof showToast === 'function') window.showToast("Message deleted", "success");
            } catch (err) {
                // A thrown DELETE (transport failure or a rejecting stub) used
                // to escape as an unhandled rejection: the user saw nothing and
                // the row just stayed. Surface a retryable error; the guard is
                // released below so the action can be retried.
                const detail = err && err.message ? err.message : "network error";
                if (typeof showToast === 'function') window.showToast("Failed to delete message: " + detail, "error");
            } finally {
                // Always release, including on a refused or thrown request, so
                // a later click can delete again. The pending state is cleared
                // last so the row is never interactive while the guard is still
                // held (a success already removed the row, so this is a no-op).
                this._deleting.delete(deleteKey);
                if (pending) pending({ id: msgIdStr, channel_id: channelId, pending: false });
            }
        },

        // Reaction add/remove live in modules/messages/message-reactions.js,
        // which is the single owner of window.addReaction / window.removeReaction.
        // The non-optimistic stubs that used to sit here made the global bridge
        // in messages.js shadow that implementation.
        async toggleReaction(messageId, emoji, renderCallback = null) {
            if (!AppState.currentChannel) return;
            const channelId = AppState.currentChannel.id;
            const messages = AppState.messages[channelId] || [];
            const message = messages.find((m) => String(m.id) === String(messageId));
            if (!message) return;

            // Collapse repeat clicks on the same reaction while its PUT/DELETE
            // is pending. The optimistic toggle flips `me` between two rapid
            // clicks, so without this guard they issue opposite requests that
            // race the server. The key includes the account scope so a same-tab
            // account switch cannot suppress the new account's toggle under an
            // identical message id + emoji.
            const reactionKey = `${currentMessageAccountScope()}|${channelId}|${String(messageId)}|${emoji}`;
            if (this._reacting.has(reactionKey)) return;
            this._reacting.add(reactionKey);
            try {
                const reaction = message.reactions?.find((r) => r.emoji === emoji);
                const isRemoving = !!reaction?.me;

                // OPTIMISTIC UPDATE
                if (!message.reactions) message.reactions = [];
                const existing = message.reactions.find(r => r.emoji === emoji);

                if (isRemoving) {
                    if (existing) {
                        existing.count--;
                        existing.me = false;
                        if (existing.count <= 0) message.reactions = message.reactions.filter(r => r.emoji !== emoji);
                    }
                } else {
                    if (existing) {
                        existing.count++;
                        existing.me = true;
                    } else {
                        message.reactions.push({ emoji: emoji, count: 1, me: true });
                    }
                }
                // The render signature is memoized; an in-place tally change must
                // drop the cached entry before the optimistic repaint below.
                invalidateReactionAggregate(messageId);

                // Resolve callback: caller-provided explicit parameter wins,
                // otherwise fall back to the bound instance property, then to
                // the global `renderMessages` shim.  Without this fallback
                // chain the optimistic update silently fails to repaint the
                // message row (the bug report from the audit).
                const callback =
                    (typeof renderCallback === 'function' && renderCallback) ||
                    (typeof this.renderCallback === 'function' && this.renderCallback) ||
                    null;
                if (callback) {
                    callback(channelId);
                } else if (typeof window.renderMessages === 'function') {
                    window.renderMessages(channelId);
                }

                // A reaction PUT/DELETE is idempotent, so a transient failure (a
                // dropped connection, a 503) gets one quiet retry before the
                // optimistic toggle is rolled back. retryWhenTransient also
                // normalises a thrown call — a wrapper can reject before it reaches
                // request(), e.g. encodeURIComponent on a malformed emoji — into
                // the same {error} shape, so a rejection never leaves the toggle
                // half-applied either.
                const result = await retryWhenTransient(() =>
                    isRemoving
                        ? PlexiAPI.removeReaction(channelId, messageId, emoji)
                        : PlexiAPI.addReaction(channelId, messageId, emoji)
                );

                if (result && result.error) {
                    if (isRemoving) {
                        const rollbackReaction = message.reactions.find((r) => r.emoji === emoji);
                        if (rollbackReaction) {
                            rollbackReaction.count++;
                            rollbackReaction.me = true;
                        } else {
                            message.reactions.push({ emoji: emoji, count: 1, me: true });
                        }
                    } else {
                        const rollbackReaction = message.reactions.find((r) => r.emoji === emoji);
                        if (rollbackReaction) {
                            rollbackReaction.count--;
                            rollbackReaction.me = false;
                            if (rollbackReaction.count <= 0) {
                                message.reactions = message.reactions.filter((r) => r.emoji !== emoji);
                            }
                        }
                    }
                    invalidateReactionAggregate(messageId);

                    if (callback) {
                        callback(channelId);
                    } else if (typeof window.renderMessages === 'function') {
                        window.renderMessages(channelId);
                    }

                    if (typeof showToast === 'function') {
                        window.showToast("Failed to update reaction: " + result.error.message, "error");
                    }
                } else if (typeof showToast === 'function') {
                    // The optimistic repaint moves aria-pressed and the chip's
                    // accessible name, but used to announce nothing on success:
                    // screen readers only heard failures. Route the successful
                    // outcome through the same announcer (pin/unpin already do),
                    // naming the emoji and what happened.
                    window.showToast(
                        `Reaction ${isRemoving ? "removed" : "added"}: ${emoji}`,
                        "success"
                    );
                }
            } finally {
                // Release on success, refusal, or a thrown call so a later
                // click can toggle again -- the guard must never get stuck.
                this._reacting.delete(reactionKey);
            }
        },

        async pinMessage(messageId) {
            if (!AppState.currentChannel) return;
            const result = await PlexiAPI.pinMessage(AppState.currentChannel.id, messageId);
            if (result.error) {
                if (typeof showToast === 'function') window.showToast("Failed to pin message: " + result.error.message, "error");
                return;
            }
            const messages = AppState.messages[AppState.currentChannel.id] || [];
            const message = messages.find((m) => String(m.id) === String(messageId));
            if (message) message.pinned = true;
            if (typeof showToast === 'function') window.showToast("Message pinned", "success");
        },

        async unpinMessage(messageId) {
            if (!AppState.currentChannel) return false;
            const result = await PlexiAPI.unpinMessage(AppState.currentChannel.id, messageId);
            if (result?.error) {
                if (typeof showToast === 'function') window.showToast("Failed to unpin message: " + result.error.message, "error");
                return false;
            }
            const messages = AppState.messages[AppState.currentChannel.id] || [];
            const message = messages.find((m) => String(m.id) === String(messageId));
            if (message) message.pinned = false;
            if (typeof showToast === 'function') window.showToast("Message unpinned", "success");
            // Callers that paint from local pin state (the pinned-messages
            // modal) need an explicit outcome: resolving undefined on both
            // branches made a failed unpin indistinguishable from success.
            return true;
        },

        async searchMessages(query, opts = {}) {
            let forceServer = false;
            let searchOpts = {};
            if (typeof opts === 'boolean') {
                forceServer = opts;
            } else if (opts && typeof opts === 'object') {
                forceServer = !!opts.forceServer;
                searchOpts = opts;
            }
            if (!query || query.trim().length < 2) {
                if (typeof showToast === 'function') window.showToast("Search query must be at least 2 characters", "error");
                return [];
            }
            const trimmed = query.trim();
            const searchTerm = trimmed.toLowerCase();

            // Try global search first (supports advanced filters like from:, has:, etc.)
            // Pass current channel/server as scope when not explicitly overridden
            const scopeChannelId = searchOpts.channelId || AppState.currentChannel?.id || null;
            const scopeServerId = searchOpts.serverId || AppState.currentServer?.id || null;
            const useGlobal = typeof PlexiAPI.searchMessagesGlobal === 'function';
            // A structured {error} page must reach the caller instead of being
            // swallowed by the fallback path below.
            let globalSearchError = null;
            if (useGlobal) {
                try {
                    const globalParams = { limit: 25 };
                    // Auto-scope: if user hasn't used explicit filters, scope to current channel/server
                    // when in a channel context, otherwise search globally. An explicit
                    // global marker (opts.global from the "Everywhere" scope button)
                    // counts as an explicit scope so filter-only queries like
                    // mentions:me are not silently narrowed to the current channel.
                    const hasExplicitScope = trimmed.includes('in:') || trimmed.includes('from:') || searchOpts.serverId || searchOpts.channelId || !!searchOpts.global;
                    if (!hasExplicitScope && scopeChannelId && !forceServer) {
                        globalParams.channelId = scopeChannelId;
                    } else if (!hasExplicitScope && scopeServerId && !scopeChannelId) {
                        globalParams.serverId = scopeServerId;
                    } else {
                        if (searchOpts.channelId) globalParams.channelId = searchOpts.channelId;
                        if (searchOpts.serverId) globalParams.serverId = searchOpts.serverId;
                        if (searchOpts.authorId) globalParams.authorId = searchOpts.authorId;
                    }
                    if (searchOpts.cursor) globalParams.cursor = searchOpts.cursor;
                    const page = await PlexiAPI.searchMessagesGlobal(trimmed, globalParams);
                    if (page && page.error) {
                        // Record the failure rather than falling through: the old
                        // path returned [] and the UI rendered "No messages found",
                        // so a broken search looked like an empty result set.
                        globalSearchError = page.error;
                    } else if (page && !page.error) {
                        const results = page.results || page;
                        if (Array.isArray(results) && results.length > 0) return results.slice(0, 25);
                        // If global returned structured page with no results, fall through to local/legacy
                        if (Array.isArray(results) && results.length === 0 && hasExplicitScope) return [];
                    }
                } catch (e) {
                    console.warn('Global search failed, falling back:', e);
                }
                if (globalSearchError) {
                    const detail = (globalSearchError && globalSearchError.message)
                        ? globalSearchError.message : String(globalSearchError);
                    // Throw outside the try/catch above so the message-search UI
                    // reaches its distinct error branch instead of rendering [].
                    throw new Error(detail || 'Search failed');
                }
            }

            // Local cache fast-path (client-side filtering) when not forced to server
            if (!forceServer && scopeChannelId) {
                const cachedMessages = AppState.messages[scopeChannelId] || [];
                const indexedDbMessages = (typeof getCachedMessages === 'function') ? await getCachedMessages(scopeChannelId, 500) : [];
                const allMessages = [...cachedMessages];
                for (const msg of indexedDbMessages) {
                    if (!allMessages.find((m) => String(m.id) === String(msg.id))) allMessages.push(msg);
                }
                if (allMessages.length > 0) {
                    const clientResults = allMessages.filter((msg) => {
                        const content = (msg.content || "").toLowerCase();
                        const author = (msg.author_username || "").toLowerCase();
                        return content.includes(searchTerm) || author.includes(searchTerm);
                    });
                    clientResults.sort((a, b) => {
                        const aContent = (a.content || "").toLowerCase();
                        const bContent = (b.content || "").toLowerCase();
                        const aExact = aContent.includes(searchTerm);
                        const bExact = bContent.includes(searchTerm);
                        if (aExact && !bExact) return -1;
                        if (!aExact && bExact) return 1;
                        return b.created_at - a.created_at;
                    });
                    if (clientResults.length > 0) return clientResults.slice(0, 25);
                }
            }

            // Legacy per-channel endpoint fallback
            if (!scopeChannelId) {
                if (typeof showToast === 'function') window.showToast("Select a channel first", "error");
                return [];
            }
            const result = await PlexiAPI.searchMessages(scopeChannelId, trimmed);
            if (result.error) {
                if (typeof showToast === 'function') window.showToast("Search failed: " + result.error.message, "error");
                return [];
            }
            return Array.isArray(result) ? result : (result.results || []);
        },

        // Guard key for a poll vote: scoped to the signed-in account, the
        // message and poll, and the option(s) themselves (sorted so multi-select
        // order does not matter). A repeat click on the same option while its
        // POST/PUT is pending is collapsed; different options stay independent.
        _pollVoteKey(messageId, pollId, optionIds) {
            const options = Array.isArray(optionIds)
                ? optionIds.map(String).sort().join(',')
                : String(optionIds ?? '');
            return `${currentMessageAccountScope()}|${String(messageId)}|${String(pollId)}|${options}`;
        },

        async voteOnPoll(messageId, pollId, optionIds) {
            const voteKey = this._pollVoteKey(messageId, pollId, optionIds);
            if (this._voting.has(voteKey)) return;
            this._voting.add(voteKey);
            try {
                const result = await PlexiAPI.voteOnPoll(pollId, optionIds);
                if (result.error) {
                    if (typeof showToast === 'function') window.showToast("Failed to vote: " + result.error.message, "error");
                    return false;
                }
                this._applyPollResults(messageId, result);
                return true;
            } finally {
                // Always release, including on a refused or thrown request, so
                // a retry is never permanently blocked.
                this._voting.delete(voteKey);
            }
        },

        async changePollVote(messageId, pollId, optionIds) {
            const voteKey = this._pollVoteKey(messageId, pollId, optionIds);
            if (this._voting.has(voteKey)) return;
            this._voting.add(voteKey);
            try {
                const result = await PlexiAPI.changeVoteOnPoll(pollId, optionIds);
                if (result.error) {
                    if (typeof showToast === 'function') window.showToast("Failed to change vote: " + result.error.message, "error");
                    return false;
                }
                this._applyPollResults(messageId, result);
                return true;
            } finally {
                this._voting.delete(voteKey);
            }
        },

        _applyPollResults(messageId, result) {
            this._updateMessagePollState(messageId, (message) => {
                const poll = message.poll || {};
                return {
                    ...message,
                    _forceVoteMode: false,
                    poll_results: result,
                    poll: {
                        ...poll,
                        total_votes: result.total_votes ?? poll.total_votes,
                        // PollResultsResponse nests the live poll under
                        // result.poll; the root-level is_ended fallback keeps
                        // this working if the wire shape ever flattens.
                        is_ended: result.poll?.is_ended ?? result.is_ended ?? poll.is_ended,
                    },
                };
            });
        },

        async handlePollUpdate(data) {
            // Realtime POLL_UPDATE from the gateway: another viewer voted,
            // changed/removed a vote, or the poll was closed. The payload
            // carries identifiers only; refetch results with our own
            // credentials so per-viewer visibility is respected.
            const pollId = data?.poll_id ?? data?.poll?.id;
            if (pollId === undefined || pollId === null) return;
            let messageId = data.message_id;
            if (!messageId) {
                for (const channelId in AppState.messages) {
                    const found = AppState.messages[channelId].find(
                        m => String(m.poll?.id || m.poll?.poll_id) === String(pollId)
                    );
                    if (found) { messageId = found.id; break; }
                }
            }
            if (!messageId) return;
            await this.fetchPollResults(messageId, pollId);
        },

        async fetchPollResults(messageId, pollId) {
            const result = await PlexiAPI.getPollResults(pollId);
            if (result.error) {
                if (typeof showToast === 'function') window.showToast("Failed to load results: " + result.error.message, "error");
                return;
            }
            this._updateMessagePollState(messageId, (message) => {
                const poll = message.poll || {};
                return {
                    ...message,
                    poll_results: result,
                    poll: {
                        ...poll,
                        total_votes: result.total_votes ?? poll.total_votes,
                        is_ended: result.poll?.is_ended ?? result.is_ended ?? poll.is_ended,
                    },
                };
            });
        },

        handleNewMessage(data, handlers) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = data.channel_id;
            if (!AppState.messages[channelId]) AppState.messages[channelId] = [];
            if (!AppState.messages[channelId].find(m => String(m.id) === String(data.id))) {
                AppState.messages[channelId].push(data);
                const currentChannelId = AppState.currentChannel?.id;
                const systemEvent = isSystemEvent(data);
                if (currentChannelId && String(currentChannelId) === String(channelId)) {
                    const ui = window.MessageUI;
                    if (ui && typeof ui.queueMessageAppend === 'function') {
                        ui.queueMessageAppend(data, handlers);
                    } else if (handlers && handlers.onNewMessageRender) {
                        handlers.onNewMessageRender(data);
                    }
                } else {
                    const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
                    if (!systemEvent && String(data.author_id) !== myId && !data._isOwnMessage) {
                        AppState.unreadCounts[channelId] = (AppState.unreadCounts[channelId] || 0) + 1;
                        if (typeof updateUnreadUI === "function") updateUnreadUI();
                    }
                }
                if (typeof cacheMessages === 'function') cacheMessages(channelId, [data]);

                // If this is a DM for a conversation not yet in the sidebar, refresh it
                // so new DMs appear without a manual reload.
                const myId2 = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
                const isDM = !data.server_id || String(data.server_id) === "0";
                if (!systemEvent && isDM && String(data.author_id) !== myId2) {
                    const known = (AppState.dmChannels || []).some(ch => String(ch.id) === String(channelId));
                    if (!known && typeof window.loadFriendsList === 'function') {
                        clearTimeout(this._dmRefreshTimer);
                        this._dmRefreshTimer = setTimeout(() => window.loadFriendsList(), 500);
                    }
                }
            }
            if (isSafeStateKey(data.author_id) && AppState.typingUsers[channelId]?.[data.author_id]) {
                const entry = AppState.typingUsers[channelId][data.author_id];
                if (entry.timeoutId) clearTimeout(entry.timeoutId);
                delete AppState.typingUsers[channelId][data.author_id];
                if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
            }
        },

        handleMessageUpdate(data, handlers) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = data.channel_id;
            if (!AppState.messages[channelId]) return;
            const index = AppState.messages[channelId].findIndex(m => String(m.id) === String(data.id));
            if (index !== -1) {
                const existing = AppState.messages[channelId][index];
                const read_count = Math.max(existing.read_count || 0, data.read_count || 0);
                const delivery_count = Math.max(existing.delivery_count || 0, data.delivery_count || 0);
                AppState.messages[channelId][index] = {
                    ...existing, ...data, read_count, delivery_count,
                    read_by: (data.read_by && data.read_by.length >= (existing.read_by || []).length) ? data.read_by : existing.read_by
                };
                if (String(AppState.currentChannel?.id) === String(channelId)) {
                    if (handlers && handlers.onMessageUpdateRender) handlers.onMessageUpdateRender(AppState.messages[channelId][index], index);
                }
            }
        },

        handleMessageDelete(data, handlers) {
            // A missing channel_id is allowed (the handler searches for the
            // message below), but an unsafe *present* key must be rejected.
            if (!data || (data.channel_id != null && !isSafeStateKey(data.channel_id))) return;
            let channelId = data.channel_id;
            const msgIdStr = String(data.id);

            // If channelId not provided, search for it in AppState
            if (!channelId) {
                for (const cid in AppState.messages) {
                    if (AppState.messages[cid].some(m => String(m.id) === msgIdStr)) {
                        channelId = cid;
                        break;
                    }
                }
            }

            if (channelId && AppState.messages[channelId]) {
                // Remove from local memory state
                AppState.messages[channelId] = AppState.messages[channelId].filter(m => String(m.id) !== msgIdStr);
            }

            // Remove from IndexedDB cache
            if (typeof window.deleteCachedMessage === 'function') {
                window.deleteCachedMessage(msgIdStr);
            }

            const currentChannelId = AppState.currentChannel?.id;
            if (currentChannelId && (String(currentChannelId) === String(channelId) || !channelId)) {
                if (handlers && handlers.onMessageDeleteRender) handlers.onMessageDeleteRender({ ...data, channel_id: channelId || currentChannelId });
            }
        },

        _updateMessagePollState(messageId, updateFn) {
            const targetId = String(messageId);
            for (const channelId in AppState.messages) {
                const idx = AppState.messages[channelId].findIndex(m => String(m.id) === targetId);
                if (idx !== -1) {
                    const updated = updateFn(AppState.messages[channelId][idx]);
                    AppState.messages[channelId][idx] = updated;
                    if (String(AppState.currentChannel?.id) === String(channelId) && typeof window.handleMessageUpdate === 'function') {
                        window.handleMessageUpdate(updated);
                    }
                    return updated;
                }
            }
            return null;
        },

        handleMessageAck(data) {
            if (!data || !isSafeStateKey(data.channel_id) || !isSafeStateKey(data.user_id)) return;
            const { channel_id, user_id, message_id } = data;
            if (!AppState.messages[channel_id]) return;

            const currentUserObj = AppState.currentUser || {};
            const myId = String(currentUserObj.id || currentUserObj.user_id || "");
            const ackUserId = String(user_id);

            // Handle "read all" (null message_id) by using a very large number
            const ackMessageId = message_id ? BigInt(message_id) : BigInt("999999999999999999999");

            // Skip if user has disabled read receipts
            if (AppState.messagingSettings?.read_receipts_enabled === false) return;

            // Fetch username for the person who read
            let username = data.username;
            if (!username && AppState.currentServer) {
                const members = AppState.members[AppState.currentServer.id] || [];
                const member = members.find(m => String(m.user_id || m.id) === ackUserId);
                username = member?.username || member?.nickname || "Someone";
            }
            if (!username) username = "Someone";

            let stateChanged = false;
            const updatedMessages = [];

            AppState.messages[channel_id].forEach((m) => {
                const msgId = BigInt(m.id);
                if (msgId > ackMessageId) return;

                // Scenario 1: Someone ELSE read OUR message (Outgoing Read Receipt)
                if (String(m.author_id) === myId && ackUserId !== myId) {
                    if (!m.read_by) m.read_by = [];
                    // read_by must stay ReaderInfo-shaped ({id, username}) to
                    // match the REST schema; pushing bare strings used to
                    // leave mixed-type entries that rendered as empty rows
                    // in the readers modal.
                    const known = m.read_by.some(r => String((r && r.id) ?? r) === ackUserId);
                    if (!known) {
                        m.read_by.push({ id: ackUserId, username });
                        // read_by is mutated in place: drop the memoized
                        // signature before any repaint reads messageSignature().
                        invalidateReaderSignature(m.id);
                        m.read_count = Math.max(m.read_count || 0, m.read_by.length);
                        updatedMessages.push(m);
                        stateChanged = true;
                    }
                }

                // Scenario 2: WE read messages (Sync our own unread status from another device)
                if (ackUserId === myId) {
                    if (!m.read) {
                        m.read = true;
                        stateChanged = true;
                    }
                }
            });

            // Update unread count if we were the one who acked
            if (ackUserId === myId && String(AppState.currentChannel?.id) === String(channel_id)) {
                AppState.unreadCounts[channel_id] = 0;
                if (typeof updateUnreadUI === "function") updateUnreadUI();
            }

            // If something changed and we are looking at this channel, trigger a targeted UI update
            if (stateChanged && String(AppState.currentChannel?.id) === String(channel_id)) {
                if (updatedMessages.length > 0 && typeof MessageUI !== 'undefined' && typeof MessageUI.updateMessageStatusInDOM === 'function') {
                    updatedMessages.forEach(m => MessageUI.updateMessageStatusInDOM(m.id, m));
                }
                // Persist changes to cache
                if (typeof cacheMessages === 'function') cacheMessages(channel_id, AppState.messages[channel_id]);
            }
            // Update readers list if it's open for any of the updated messages
            if (updatedMessages.length > 0 && typeof window.updateReadersList === 'function') {
                updatedMessages.forEach(m => window.updateReadersList(m));
            }
        },

        handleReactionAdd(data, renderCallback) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = String(data.channel_id);
            if (!AppState.messages[channelId]) return;
            const message = AppState.messages[channelId].find(m => String(m.id) === String(data.message_id));
            if (!message) return;
            if (!message.reactions) message.reactions = [];
            const existing = message.reactions.find(r => r.emoji === data.emoji);
            if (existing) {
                existing.count++;
                if (String(data.user_id) === String(AppState.currentUser?.id)) existing.me = true;
            } else {
                message.reactions.push({ emoji: data.emoji, count: 1, me: String(data.user_id) === String(AppState.currentUser?.id) });
            }
            invalidateReactionAggregate(message.id);
            if (String(AppState.currentChannel?.id) === channelId) renderCallback(message);
        },

        handleReactionRemove(data, renderCallback) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = String(data.channel_id);
            if (!AppState.messages[channelId]) return;
            const message = AppState.messages[channelId].find(m => String(m.id) === String(data.message_id));
            if (!message || !message.reactions) return;
            const existing = message.reactions.find(r => r.emoji === data.emoji);
            if (existing) {
                existing.count--;
                if (String(data.user_id) === String(AppState.currentUser?.id)) existing.me = false;
                if (existing.count <= 0) message.reactions = message.reactions.filter(r => r.emoji !== data.emoji);
            }
            invalidateReactionAggregate(message.id);
            if (String(AppState.currentChannel?.id) === channelId) renderCallback(message);
        },

        // Moderator cleared every reaction of one emoji on this message.
        handleReactionRemoveEmoji(data, renderCallback) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = String(data.channel_id);
            if (!AppState.messages[channelId]) return;
            const message = AppState.messages[channelId].find(m => String(m.id) === String(data.message_id));
            if (!message || !message.reactions) return;
            message.reactions = message.reactions.filter(r => r.emoji !== data.emoji);
            invalidateReactionAggregate(message.id);
            if (typeof cacheMessages === 'function') cacheMessages(channelId, AppState.messages[channelId]);
            if (typeof renderCallback === 'function' && String(AppState.currentChannel?.id) === channelId) {
                renderCallback(message);
            }
        },

        handleReactionRemoveAll(data, renderCallback) {
            if (!data || !isSafeStateKey(data.channel_id)) return;
            const channelId = String(data.channel_id);
            if (!AppState.messages[channelId]) return;
            const message = AppState.messages[channelId].find(m => String(m.id) === String(data.message_id));
            if (!message) return;
            message.reactions = [];
            invalidateReactionAggregate(message.id);
            if (typeof cacheMessages === 'function') cacheMessages(channelId, AppState.messages[channelId]);
            if (typeof renderCallback === 'function' && String(AppState.currentChannel?.id) === channelId) {
                renderCallback(message);
            }
        },

        invalidateMessages(channelId, messageIds) {
            if (!channelId || !AppState.messages[channelId]) return;
            const ids = (messageIds || []).map(String);
            if (ids.length) {
                AppState.messages[channelId] = AppState.messages[channelId].filter(m => ids.indexOf(String(m.id)) === -1);
                if (typeof window.deleteCachedMessage === 'function') {
                    ids.forEach(id => window.deleteCachedMessage(id));
                }
            }
            if (typeof cacheMessages === 'function') cacheMessages(channelId, AppState.messages[channelId]);
        },

        handleTypingStart(data) {
            if (!data || !isSafeStateKey(data.channel_id) || !isSafeStateKey(data.user_id)) return;
            if (String(data.channel_id) !== String(AppState.currentChannel?.id)) return;
            if (String(data.user_id) === String(AppState.currentUser?.id)) return;
            if (!AppState.typingUsers[data.channel_id]) AppState.typingUsers[data.channel_id] = {};
            const channelTyping = AppState.typingUsers[data.channel_id];
            // Bound the actor set: a flood of unique user_ids must not grow the
            // map or the live timer count without limit. Before admitting a
            // brand-new actor into a full bucket, evict the stalest one. An
            // existing actor re-announcing merely refreshes its own entry.
            if (!Object.prototype.hasOwnProperty.call(channelTyping, data.user_id) &&
                Object.keys(channelTyping).length >= MAX_TYPING_USERS_PER_CHANNEL) {
                evictOldestTypingActor(channelTyping);
            }
            const existingEntry = channelTyping[data.user_id];
            if (existingEntry?.timeoutId) clearTimeout(existingEntry.timeoutId);
            const timeoutId = setTimeout(() => {
                if (AppState.typingUsers[data.channel_id]?.[data.user_id]) {
                    delete AppState.typingUsers[data.channel_id][data.user_id];
                    if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
                }
            }, 7000);
            channelTyping[data.user_id] = { username: data.username || "Someone", timestamp: Date.now(), timeoutId };
            if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
        },

        handleTypingStop(data) {
            if (!data || !isSafeStateKey(data.channel_id) || !isSafeStateKey(data.user_id)) return;
            const channelId = data.channel_id;
            if (AppState.typingUsers[channelId]?.[data.user_id]) {
                if (AppState.typingUsers[channelId][data.user_id].timeoutId) clearTimeout(AppState.typingUsers[channelId][data.user_id].timeoutId);
                delete AppState.typingUsers[channelId][data.user_id];
                if (String(channelId) === String(AppState.currentChannel?.id)) {
                    if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
                }
            }
        },

        typingTimeout: null,
        lastTypingSent: 0,
        lastTypingChannelId: null,
        TYPING_THROTTLE_MS: 3000,

        sendTypingIndicator() {
            if (!AppState.currentChannel) return;
            if (AppState.currentChannel.channel_type === "notes" || AppState.currentChannel.channel_type === "voice" || AppState.currentChannel.channel_type === "stage") return;
            const now = Date.now();
            const channelId = AppState.currentChannel.id;
            if (this.lastTypingChannelId && this.lastTypingChannelId !== channelId) {
                if (WebSocketManager.isConnected()) WebSocketManager.sendTypingStop(this.lastTypingChannelId);
                this.lastTypingSent = 0;
            }
            this.lastTypingChannelId = channelId;
            if (now - this.lastTypingSent < this.TYPING_THROTTLE_MS) return;
            this.lastTypingSent = now;
            if (WebSocketManager.isConnected()) WebSocketManager.sendTypingStart(channelId);
            else PlexiAPI.triggerTyping(channelId).catch(() => {});
            if (this.typingTimeout) clearTimeout(this.typingTimeout);
            this.typingTimeout = setTimeout(() => { this.typingTimeout = null; }, this.TYPING_THROTTLE_MS);
        },

        stopTypingIndicator() {
            if (!this.lastTypingChannelId) return;
            if (WebSocketManager.isConnected()) WebSocketManager.sendTypingStop(this.lastTypingChannelId);
            this.lastTypingSent = 0;
            this.lastTypingChannelId = null;
            if (this.typingTimeout) {
                clearTimeout(this.typingTimeout);
                this.typingTimeout = null;
            }
        },

        clearTypingStateForChannel(channelId) {
            if (!channelId) return;
            const channelTyping = AppState.typingUsers[channelId];
            if (channelTyping) {
                Object.values(channelTyping).forEach(entry => { if (entry.timeoutId) clearTimeout(entry.timeoutId); });
                delete AppState.typingUsers[channelId];
                // The indicator is one shared DOM element. Dropping the state
                // without refreshing leaves the previous channel's typists on
                // screen until somebody in the new channel sends TYPING_START.
                if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
            }
        },

        clearAllTypingState() {
            Object.keys(AppState.typingUsers).forEach(id => this.clearTypingStateForChannel(id));
            AppState.typingUsers = {};
            this.stopTypingIndicator();
            // Account/server switches wipe every map; make sure no typing label
            // belonging to the previous account is left painted in the DOM.
            if (typeof window.updateTypingIndicator === 'function') window.updateTypingIndicator();
        },

        // Presence updates change a dot class, not the message itself. Apply
        // them in place so a status flip never triggers a message-list repaint.
        refreshMessagePresence(authorId) {
            // The cached status is stale the moment a presence frame lands.
            this.invalidatePresenceMemo(authorId);
            const ui = window.MessageUI;
            if (ui && typeof ui.updatePresenceInDOM === 'function') {
                return ui.updatePresenceInDOM(authorId);
            }
            return 0;
        },

        // One DOM pass for a whole gateway burst. Even a 500-frame presence
        // flood names only a handful of distinct authors, so this keeps dot
        // refreshes O(rows), not O(frames x rows).
        refreshMessagePresences(authorIds) {
            const ids = new Set();
            for (const id of authorIds || []) {
                if (id == null) continue;
                ids.add(String(id));
                this.invalidatePresenceMemo(id);
            }
            if (ids.size === 0) return 0;
            const ui = window.MessageUI;
            if (ui && typeof ui.updatePresenceInDOM === 'function') {
                return ui.updatePresenceInDOM(null, ids);
            }
            return 0;
        },

        incrementUnreadBelow() {
            const scrollBtn = document.getElementById("scroll-to-bottom-btn");
            if (!scrollBtn || scrollBtn.classList.contains("hidden")) return;
            AppState.unreadBelowCount = (AppState.unreadBelowCount || 0) + 1;
            const countEl = scrollBtn.querySelector(".new-messages-count");
            const count = AppState.unreadBelowCount;
            if (countEl && count > 0) {
                countEl.textContent = count > 99 ? "99+" : count;
                // The button's static aria-label ("Scroll to bottom") masks its subtree,
                // so the visual count was silent to assistive tech. Name the exact count
                // on both the live status span and the focusable button, keeping each in
                // step with the value shown on screen at every count change.
                const label = `${count} new message${count === 1 ? "" : "s"} below`;
                countEl.setAttribute("aria-label", label);
                scrollBtn.setAttribute("aria-label", `Scroll to bottom, ${label}`);
            }
        }
    };
})();
