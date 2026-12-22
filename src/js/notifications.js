/**
 * Plexichat Notification System
 * Handles browser notifications, in-app notifications, and sounds
 */

// Notification ids, titles and previews are server/gateway-controlled and are
// interpolated into innerHTML below. Use the statically imported escapers so a
// replaced `window.escapeHtml` / `window.escapeAttribute` bridge cannot turn
// that render into a stored-XSS sink.
import { escapeHtml, escapeAttribute } from './ui/sanitize.js';
// The notifications dropdown is a bell-toggled panel with the same
// open/close shape as the artifacts pane / thread drawer, but it never
// registered with the shared history-dismiss guard: with the dropdown
// open, browser/Android Back replayed the channel entry underneath it
// instead of closing the panel. Opening arms the guard and every close
// path (bell re-click, outside click, Escape, Back, row navigation)
// unregisters through the same key.
import { registerHistoryDismiss, unregisterHistoryDismiss } from './ui/history-dismiss.js';

// `renderNotifications()` is a hot path: every addNotification / markRead /
// markAllRead / load rebuilds the whole dropdown. The stored feed is already
// capped at 100 rows (`_pruneToNewest`), but mounting all 100 still formatted
// 100 timestamps, rendered 100 avatars and bound 200 listeners on *every*
// render. The dropdown can only show a handful of rows at once, so mount only
// the newest window. The full feed stays in memory for unread counts/badge
// parity; only the DOM is bounded.
const MAX_RENDERED_NOTIFICATIONS = 30;

// Browser notifications are OS-level overlays, each with its own close timer.
// A replayed gateway frame (same `tag`) or a flood of distinct tags could
// otherwise call `new Notification()` without limit, stacking duplicate alerts
// and 5-second timers. Keep one live notification per tag and cap the total;
// creating a new one closes the previous entry for that tag and, at the cap,
// the oldest entry overall. `tag`/`renotify` are browser hints only — they do
// not stop the JS objects/timers from being allocated, so this bound is client
// side.
const MAX_ACTIVE_BROWSER_NOTIFICATIONS = 10;

// Pure values derived from notification fields are memoized across re-renders.
// The cache is keyed by the primitive inputs, never by the notification object
// (those are replaced by spread merges in addNotification /
// addServerNotification), and namespaced per value kind so an id string can
// never collide with a title, preview or timestamp. Bounded so a hostile feed
// of unique values cannot grow it without limit.
const DERIVED_CACHE_LIMIT = 256;
const _derivedCache = new Map();
function cachedDerived(kind, keyInput, compute) {
    const key = `${kind}\u0000${keyInput}`;
    if (_derivedCache.has(key)) return _derivedCache.get(key);
    const value = compute();
    if (_derivedCache.size >= DERIVED_CACHE_LIMIT) _derivedCache.clear();
    _derivedCache.set(key, value);
    return value;
}
function cachedEscapeAttribute(value) {
    const raw = String(value ?? '');
    return cachedDerived('attr', raw, () => escapeAttribute(raw));
}
function cachedEscapeHtml(value) {
    const raw = String(value ?? '');
    return cachedDerived('html', raw, () => escapeHtml(raw));
}
function cachedFormatTimestamp(createdAt) {
    const tsKey = Number(createdAt) || 0;
    // Relative formatters ("2m ago") depend on the wall clock as well as the
    // timestamp. Bucketing the key by minute keeps the label fresh (never more
    // than a minute stale) while still making bursts of re-renders cache hits.
    const clockBucket = Math.floor(Date.now() / 60000);
    return cachedDerived('time', `${tsKey}:${clockBucket}`, () => formatTimestamp(createdAt));
}

// Link parsing is the other pure derivation in the same list hot path: the
// inbox loader calls `_channelFromLink` / `_messageFromLink` for every server
// row and gateway dispatch does the same for every frame. Both helpers used
// to allocate their RegExp literals on each call. Hoist the patterns and
// memoize the primitive results by the string link, so a burst of rows that
// share a link parses it once instead of once per row. Non-string inputs
// bypass the cache entirely: exotic `toString` / `match` side effects keep
// exactly their original call-by-call semantics.
const NOTIFICATION_LINK_RE = /\/channels\/([^/]+)\/([^/]+)\/[^/]+\/?$/;
const NOTIFICATION_LINK_QUERY_RE = /[?#]/;
const LINK_DERIVATION_CACHE_LIMIT = 256;
const _linkDerivationCache = new Map();

/** Diagnostics seam: how many real link derivations ran (perf regression tests). */
export const notificationLinkStats = { derivations: 0 };

/** Reset link derivation counters and the bounded memo (test seam). */
export function resetNotificationLinkStats() {
    notificationLinkStats.derivations = 0;
    _linkDerivationCache.clear();
}

function cachedLinkDerivation(kind, link, compute) {
    if (typeof link !== 'string') {
        notificationLinkStats.derivations += 1;
        return compute();
    }
    const key = `${kind}\u0000${link}`;
    const cached = _linkDerivationCache.get(key);
    if (cached !== undefined) return cached;
    const value = compute();
    notificationLinkStats.derivations += 1;
    if (_linkDerivationCache.size >= LINK_DERIVATION_CACHE_LIMIT) {
        const oldest = _linkDerivationCache.keys().next().value;
        if (oldest !== undefined) _linkDerivationCache.delete(oldest);
    }
    _linkDerivationCache.set(key, value);
    return value;
}

// The in-memory inbox is private per-user content (titles, content previews,
// sender ids). Its localStorage keys are namespaced by user id, but this
// singleton — the feed array, the badge count, the mute set and the live OS
// notification overlays — is module-level state that survives an in-tab
// account switch. Without an owner check a second account inherits the first
// account's notification bodies under the same tab. Track the owner of the
// in-memory feed and drop it as soon as the signed-in identity changes.
let _feedOwner = undefined;

function notificationFeedOwner() {
    try {
        const id = globalThis.window?.AppState?.currentUser?.id;
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/**
 * Fail-closed account-switch seam for the in-memory notification state.
 * reconcileUserScopedCache() (app/lifecycle.js) calls this on an identity
 * change; the display / mutation entry points also call it so a stale feed is
 * never painted even if the canonical switch hook was bypassed.
 * @returns {string} the owner whose feed is now current
 */
export function syncNotificationFeedOwner() {
    const owner = notificationFeedOwner();
    if (owner === _feedOwner) return owner;
    // 'anonymous' is not an account: the boot render runs before the session's
    // user is known, and treating that as a previous owner meant the first real
    // identity switch wiped the feed the boot load had just merged (the
    // dropdown emptied itself between opening the bell and the first click).
    // Signing OUT still reconciles, because the owner then changes away from a
    // recorded account.
    const hadOwner = _feedOwner !== undefined && _feedOwner !== 'anonymous';
    _feedOwner = owner;
    // First observation of an identity: the in-memory feed is empty at module
    // load, so there is nothing to reconcile yet. Only a *change* of owner
    // drops state — otherwise a bare render before boot would wipe a feed a
    // caller had just populated.
    if (!hadOwner) return owner;

    NotificationManager.notifications = [];
    NotificationManager.unreadCount = 0;
    NotificationManager._lastCount = 0;
    // Mutes are a per-user preference: reload them from the new account's
    // scoped key so none of user A's mute ids carry over.
    if (typeof NotificationManager.loadMutedChannels === 'function') {
        try { NotificationManager.loadMutedChannels(); } catch {}
    }
    // Detach OS-level overlays created for the previous account, including
    // their close timers, so they cannot be clicked after the switch.
    const active = NotificationManager._activeBrowserNotifications;
    if (active && typeof active.forEach === 'function') {
        for (const key of Array.from(active.keys())) {
            try { NotificationManager._closeBrowserNotification(key); } catch {}
        }
        active.clear();
    }
    // The DOM still mirrors the dropped state: the bell chip keeps the
    // previous account's unread total (and its aria-label) and the dropdown
    // keeps the previous account's private rows until some later notification
    // event happens to re-render them. Repaint both from the now-empty state.
    // updateBadge()/renderNotifications() call this seam first, but the owner
    // is already current here, so they return immediately instead of recursing.
    NotificationManager._loadFailed = false;
    try { NotificationManager.updateBadge(); } catch { /* badge unavailable */ }
    try { NotificationManager.renderNotifications(); } catch { /* list unavailable */ }
    return owner;
}
window.syncNotificationFeedOwner = syncNotificationFeedOwner;

var NotificationManager = window.NotificationManager || {
    permission: 'default',
    soundEnabled: true,
    browserEnabled: true,
    unreadCount: 0,
    notifications: [],
    _STORAGE_KEY: 'plexichat-notifications',
    _storageKey() {
        const userId = window.AppState?.currentUser?.id;
        return userId ? `${this._STORAGE_KEY}:${String(userId)}` : this._STORAGE_KEY;
    },
    // Muted-channel ids are per-user preferences. Persisting them under one
    // global key leaked a shared browser profile's mute list across accounts:
    // switching users silently inherited (and then overwrote) another user's
    // mutes. Scope the key the same way the notification feed is scoped.
    _MUTED_STORAGE_KEY: 'plexichat-muted-channels',
    _mutedStorageKey() {
        const userId = window.AppState?.currentUser?.id;
        return userId ? `${this._MUTED_STORAGE_KEY}:${String(userId)}` : this._MUTED_STORAGE_KEY;
    },
    _initialized: false,
    _lastCount: 0,
    _loading: null,
    // Single in-flight `markAllRead()` write. See that method for why repeat
    // clicks are collapsed rather than firing duplicate read-all requests.
    _markingAllRead: false,
    // Single in-flight AudioContext.resume() promise (see _playTone). Bounded
    // to one and reset when the context is recreated; never persists across
    // contexts or accounts.
    _resumePromise: null,
    // Newest cue requested while the context was suspended. A burst keeps only
    // this one: scheduling every tone on the frozen timeline made the whole
    // backlog fire together when autoplay policy finally let the context run.
    _pendingTone: null,

    // Sound files (base64 or URLs)
    sounds: {
        message: null,
        mention: null,
        call: null
    },
    // F9: the previous WAV data URIs for "message" and "mention" were
    // byte-identical (and silent), so the documented higher-pitch mention
    // beep never existed. Tones are now synthesized via WebAudio so the two
    // cues are audibly distinct; the table below is the single source.
    _toneFrequencies: {
        message: 440,
        mention: 880
    },
    _soundTones() {
        return this._toneFrequencies;
    },
    
    async init() {
        syncNotificationFeedOwner();
        if (this._initialized) return;
        this._initialized = true;

        // Load settings from localStorage. A blocked storage area used to
        // throw here, aborting init() before the UI handlers, the notification
        // load and the sound setup ran; the documented defaults apply instead.
        let soundPref;
        let browserPref;
        try {
            soundPref = localStorage.getItem('plexichat-sound-enabled');
            browserPref = localStorage.getItem('plexichat-browser-notif');
        } catch {
            // Both stay undefined, which reads as enabled below.
        }
        this.soundEnabled = soundPref !== 'false';
        this.browserEnabled = browserPref !== 'false';
        
        // Load muted channels
        this.loadMutedChannels();
        
        // Setup UI handlers
        this.setupUI();
        
        // Load notifications from API
        await this.loadNotifications();
        
        // Create audio elements for sounds
        this.initSounds();
    },
    
    initSounds() {
        // F9: synthesize distinct beeps (message 440Hz, mention 880Hz —
        // an octave apart) with a short WebAudio envelope. AudioContext is
        // created lazily on first play: constructing one before a user
        // gesture starts it "suspended" in Chrome, and autoplay policy
        // would then swallow the first cue.
        if (!this.sounds.message) {
            this.sounds.message = { tone: this._toneFrequencies.message };
            this.sounds.mention = { tone: this._toneFrequencies.mention };
        }
    },

    _ensureAudioContext() {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        if (!this._audioCtx || this._audioCtx.state === 'closed') {
            this._audioCtx = new AudioContextClass();
            // A new context starts a new resume cycle; never let a promise or
            // a cue cached for the old (closed) context leak into this one.
            this._resumePromise = null;
            this._pendingTone = null;
        }
        return this._audioCtx;
    },

    _scheduleTone(ctx, frequency) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const now = ctx.currentTime;
        osc.type = 'sine';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.5, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
    },

    _playTone(frequency) {
        try {
            const ctx = this._ensureAudioContext();
            if (!ctx) return;
            if (ctx.state !== 'suspended') {
                this._scheduleTone(ctx, frequency);
                return;
            }
            // Autoplay policy keeps the context suspended until a user
            // gesture, and currentTime is frozen meanwhile. Scheduling here
            // would stack every tone of a burst at the same instant, so keep
            // only the newest cue and play it once the context actually runs.
            this._pendingTone = frequency;
            if (this._resumePromise) return;
            let resume;
            try {
                resume = ctx.resume();
            } catch {
                resume = null;
            }
            if (!resume || typeof resume.then !== 'function') {
                // Legacy implementations return nothing: schedule best-effort
                // rather than dropping the cue.
                this._pendingTone = null;
                this._scheduleTone(ctx, frequency);
                return;
            }
            // resume() is async: state stays 'suspended' until it settles, so
            // a burst of notifications would otherwise queue one resume per
            // tone. Coalesce the whole burst behind a single in-flight promise
            // and release it on settle (or on context recreation above), so it
            // stays bounded at one promise and cannot leak across contexts.
            const settled = resume
                .then(() => {
                    const pending = this._pendingTone;
                    this._pendingTone = null;
                    if (this.soundEnabled && pending !== null
                        && this._audioCtx === ctx && ctx.state === 'running') {
                        this._scheduleTone(ctx, pending);
                    }
                })
                .catch(() => {})
                .finally(() => { this._resumePromise = null; });
            this._resumePromise = settled;
        } catch (e) {
            console.warn('Failed to play notification tone:', e);
        }
    },
    
    // The bell's dropdown is an absolutely positioned popover under
    // `.notification-bell` on desktop, but `body.mobile-layout` turns it into
    // a fixed full-width drawer. It must not stay inside the sticky
    // `.content-header` there: that header is a stacking context (--z-sticky
    // plus its backdrop-filter), so the drawer's --z-overlay tier would be
    // trapped under the bottom nav (--z-nav) no matter what z-index the drawer
    // declared, and `position: fixed` would be sized against the header
    // instead of the viewport. Re-home it on <body> while the mobile layout is
    // active, and put it back under the bell for the anchored desktop popover
    // before the next reveal.
    _mountNotificationDropdown(dropdown) {
        if (!dropdown) return;
        const bell = document.getElementById('notifications-btn')?.closest('.notification-bell');
        const host = document.body.classList.contains('mobile-layout') ? document.body : bell;
        if (host && dropdown.parentElement !== host) host.appendChild(dropdown);
    },

    setupUI() {
        const btn = document.getElementById('notifications-btn');
        const dropdown = document.getElementById('notification-dropdown');
        const markAllBtn = document.getElementById('mark-all-read-btn');

        const closeDropdown = (restoreFocus = false) => {
            if (!dropdown || dropdown.classList.contains('hidden')) return;
            dropdown.classList.add('hidden');
            btn?.setAttribute('aria-expanded', 'false');
            // Drop the Back guard on every UI close so its marker entry is
            // popped without replaying navigation; on a Back dismissal the
            // guard has already cleared the registry, so this is a no-op.
            unregisterHistoryDismiss('notification-dropdown');
            if (restoreFocus) btn?.focus();
        };

        btn?.addEventListener('click', async (e) => {
            e.stopPropagation();
            this._mountNotificationDropdown(dropdown);
            const hidden = dropdown?.classList.toggle('hidden');
            btn.setAttribute('aria-expanded', String(!hidden));
            if (hidden) {
                unregisterHistoryDismiss('notification-dropdown');
            } else if (dropdown) {
                // Arm the Back guard on reveal: Back closes the dropdown
                // (restoring focus to the bell, like Escape) instead of
                // replaying the channel entry underneath it.
                registerHistoryDismiss('notification-dropdown', () => closeDropdown(true));
            }

            // Request permission on first interaction if not yet decided
            if (this.browserEnabled && 'Notification' in window && Notification.permission === 'default') {
                this.permission = await Notification.requestPermission();
            }
        });

        // Close dropdown when clicking outside
        document.addEventListener('click', (e) => {
            if (!e.target.closest('.notification-bell') && !e.target.closest('.notification-dropdown')) {
                closeDropdown();
            }
        });

        // The bell exposes aria-haspopup/aria-expanded, so the open panel is a
        // menu-like surface: Escape must dismiss it and hand focus back to the
        // trigger instead of stranding keyboard users inside a hidden layer.
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !dropdown || dropdown.classList.contains('hidden')) return;
            e.preventDefault();
            closeDropdown(true);
        });

        markAllBtn?.addEventListener('click', () => this.markAllRead());
    },
    
    async loadNotifications(shouldPlaySound = false) {
        // Never render the previous account's in-memory feed: reconcile the
        // owner before `_loadLocal()` below reads this account's scoped key.
        syncNotificationFeedOwner();
        // Expose the round trip to assistive tech and clear any stale failure
        // from the previous attempt before the fetch starts.
        this._loadFailed = false;
        const listEl = document.getElementById('notification-list');
        listEl?.setAttribute?.('aria-busy', 'true');
        if (this._loading) {
            await this._loading;
        }
        // The signed-in account can change while the request below is in
        // flight. The feed, badge and storage key are module-level state
        // shared by the whole tab, so capture the owner now and drop this
        // continuation once it changed: otherwise the previous account's
        // page is merged into (and persisted under) the new account. A load
        // queued for the new account runs after this one and starts clean.
        const owner = syncNotificationFeedOwner();
        this._loading = (async () => {
            // Only seed from storage when there is nothing in memory.
            // `_loadLocal()` REPLACES the feed, and the storage key is
            // user-scoped: a load that ran before the session's user was known
            // wrote under the anonymous key, so re-reading here wiped the feed
            // that had just been merged and persisted under the account key --
            // the dropdown emptied itself between the bell opening and the
            // first click. An identity change already empties the feed in
            // syncNotificationFeedOwner(), so a cold start still loads.
            if (this.notifications.length === 0) {
                this._loadLocal();
            }

            let feedResult = null;
            if (typeof PlexiAPI !== 'undefined' && PlexiAPI.baseUrl) {
                try {
                    const result = await PlexiAPI.request('GET', '/users/@me/notifications?limit=50');
                    // Account switched while the page was in flight: the rows
                    // belong to the previous account, so never merge them.
                    if (owner !== syncNotificationFeedOwner()) return;
                    if (!result.error) feedResult = result;
                    else this._loadFailed = true;
                    if (!result.error && Array.isArray(result.notifications)) {
                        const seen = new Set(this.notifications.map(n => n.id));
                        result.notifications.forEach(n => {
                            const id = 'srv-' + n.id;
                            if (seen.has(id)) return;
                            this.notifications.push({
                                id,
                                type: n.type || 'mention',
                                title: n.title || 'New notification',
                                content_preview: n.content_preview || n.content || '',
                                sender_id: n.sender_id,
                                channel_id: this._channelFromLink(n.link),
                                message_id: this._messageFromLink(n.link),
                                link: n.link,
                                read: !!n.read,
                                created_at: Number(n.created_at) || Date.now(),
                                server: true
                            });
                        });
                    }
                } catch (err) {
                    // A failed fetch must not be painted as "No notifications
                    // yet": that claims the user is all caught up when the
                    // request never completed. renderNotifications() shows a
                    // retryable error state while this flag is set. Only the
                    // still-current account may be told its load failed.
                    if (owner === syncNotificationFeedOwner()) this._loadFailed = true;
                    console.warn('Failed to load server notifications:', err);
                }
            }

            this._pruneToNewest();
            // Persist what the merge just added. `_loadLocal()` REPLACES the
            // feed from storage at the top of every load, so a page that was
            // only ever merged in memory disappeared on the next load -- the
            // dropdown emptied itself the moment anything re-ran it (opening
            // the bell, a refresh) until the fetch resolved again.
            this._saveLocal();

            // Badge parity with the server: only the newest page is fetched,
            // so recounting entries here undercounts whenever older unread
            // rows exist. The endpoint now ships `total_unread`, the exact
            // user-scoped count — prefer it and add any purely-local (legacy)
            // unread entries the server does not track.
            const pageUnread = this.notifications.filter((n) => !n.read).length;
            const localOnlyUnread = this.notifications.filter(
                (n) => !n.read && !n.server && !String(n.id || '').startsWith('srv-')
            ).length;
            const servedTotal = Number(feedResult?.total_unread);
            this.unreadCount = Number.isFinite(servedTotal)
                ? Math.max(0, servedTotal) + localOnlyUnread
                : pageUnread;
            this.renderNotifications();
            this.updateBadge();

            if (shouldPlaySound && this.unreadCount > (this._lastCount || 0)) {
                this.playSound('mention');
            }
            this._lastCount = this.unreadCount;
        })().finally(() => {
            if (listEl) listEl.removeAttribute?.('aria-busy');
        });
        await this._loading;
        this._loading = null;
    },

    _loadLocal() {
        try {
            const raw = localStorage.getItem(this._storageKey());
            this.notifications = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(this.notifications)) this.notifications = [];
        } catch {
            this.notifications = [];
        }
        this.unreadCount = this.notifications.filter(n => !n.read).length;
    },

    _saveLocal() {
        try {
            localStorage.setItem(this._storageKey(), JSON.stringify(this.notifications.slice(0, 100)));
        } catch { /* ignore quota errors */ }
    },

    /**
     * Keep the list newest-first and capped at the newest 100 entries.
     *
     * Every other reader assumes that order: `_saveLocal` persists
     * `slice(0, 100)`, `renderNotifications` renders from the head, and the
     * fresh-load path below already sorted before capping. `addNotification`
     * truncated *before* sorting, so once the cap was reached the row that had
     * just been appended — the newest one, sitting at the tail of the
     * already-sorted array — was the row thrown away, and the next line then
     * persisted that unsorted, newest-less snapshot. Sort first, then cap, in
     * one place so both paths agree.
     */
    _pruneToNewest() {
        this.notifications.sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
        if (this.notifications.length > 100) this.notifications.length = 100;
    },

    _channelFromLink(link) {
        return cachedLinkDerivation('channel', link, () => {
            if (!link) return null;
            // `/channels/{server_id}/{channel_id}/{message_id}` — the channel
            // is the second segment. The server also emits a channel-less
            // `/channels/{server_id}/{message_id}` form, whose second segment
            // is the *message*: returning it as a channel would navigate the
            // click to a bogus channel, so require the full three-segment
            // shape and treat the rest as non-navigable.
            const m = link.match(NOTIFICATION_LINK_RE);
            if (!m) return null;
            return m[2];
        });
    },

    _messageFromLink(link) {
        return cachedLinkDerivation('message', link, () => {
            if (!link) return null;
            // `/channels/{server}/{channel}/{message}` ends in the message id.
            // The channel-less `/channels/{server}/{channel}` form ends in a
            // *channel* id, and returning that as the message id scrolled to
            // nothing (or to an unrelated message with the same id).
            const parts = String(link).split(NOTIFICATION_LINK_QUERY_RE)[0].split('/').filter(Boolean);
            if (parts.length !== 4 || parts[0] !== 'channels') return null;
            return parts[3];
        });
    },

    addServerNotification(notif) {
        if (!notif || !notif.id) return;
        const id = 'srv-' + String(notif.id).replace(/^srv-/, '');
        const existing = this.notifications.find(n => n.id === id) || {};
        this.addNotification({
            ...existing,
            ...notif,
            id,
            content_preview: notif.content_preview || notif.content || existing.content_preview || '',
            server: true,
            channel_id: notif.channel_id || this._channelFromLink(notif.link) || existing.channel_id || null,
            message_id: notif.message_id || this._messageFromLink(notif.link) || existing.message_id || null,
            created_at: Number(notif.created_at) || existing.created_at || Date.now()
        });
    },

    addNotification(notif) {
        syncNotificationFeedOwner();
        if (!notif || !notif.id) return;
        const idx = this.notifications.findIndex(n => n.id === notif.id);
        const before = idx >= 0 ? this.notifications[idx] : null;
        const wasUnread = before ? !before.read : false;
        if (idx >= 0) {
            this.notifications[idx] = { ...before, ...notif };
        } else {
            this.notifications.push(notif);
        }
        // The badge is server-authoritative: loadNotifications() prefers the
        // feed's `total_unread` because the locally kept page (100 rows) and the
        // fetched page (50 rows) can both omit older unread rows. Recounting the
        // cached page here dropped the badge to that page-local count on every
        // live NOTIFICATION_CREATE. Adjust the running count by the row's
        // unread delta instead, so a new unread row adds one, a read update
        // removes one, a gateway replay of a known id adds nothing, and an
        // evicted (but still server-unread) row keeps contributing to the total.
        const after = idx >= 0 ? this.notifications[idx] : notif;
        const isUnread = !after.read;
        if (isUnread !== wasUnread) {
            this.unreadCount = Math.max(0, this.unreadCount + (isUnread ? 1 : -1));
        }
        this._pruneToNewest();
        this._saveLocal();
        this.renderNotifications();
        this.updateBadge();
    },
    
    renderNotifications() {
        syncNotificationFeedOwner();
        const list = document.getElementById('notification-list');
        if (!list) return;

        // `notif.id`, `notif.title` and `notif.content_preview` come from the
        // server/gateway and are interpolated into quoted HTML attributes and
        // text nodes. A single `"` in an id used to break out of `data-id`/`id`
        // and inject arbitrary markup + event handlers into the dropdown
        // (stored XSS). These helpers used to be read from the mutable
        // `window.escapeAttribute` / `window.escapeHtml` bridges at render
        // time; any script on the page could replace those with identity
        // functions and re-open the sink. The aliases below are thin memoizers
        // that still call the statically imported escapers, so escaping cannot
        // be weakened at runtime (the cache key is the raw input value).
        // Group unread notifications ahead of read ones. The feed is strictly
        // chronological, so with a mix of seen and unseen rows a new
        // notification could be interleaved with old read ones and buried
        // inside the 320px scroll viewport. Putting every unread row in one
        // contiguous block at the top makes "what is new" scannable at a
        // glance. `filter` + `concat` is a stable partition: rows keep their
        // exact feed order *within* each group, and the stored feed is
        // untouched — unread counts, markRead and deep links still read the
        // chronological array.
        const groupedUnread = this.notifications.filter(n => !n.read);
        const groupedRead = this.notifications.filter(n => n.read);
        // Take the mount window from the grouped list. Slicing the raw feed
        // first mounted the newest 30 rows and grouped only those, so with a
        // backlog of newer read rows every unread row stayed unmounted: the
        // unread block rendered empty while the badge still counted them.
        // The cap is unchanged (at most MAX_RENDERED_NOTIFICATIONS rows);
        // only which rows it keeps is now decided after grouping.
        const visible = groupedUnread.concat(groupedRead).slice(0, MAX_RENDERED_NOTIFICATIONS);

        // addNotification / markRead / markAllRead / load (and duplicate gateway
        // packets) all call here, and most of them leave the mounted window
        // byte-for-byte unchanged. Rebuilding it reparsed every row and rebound
        // every listener for nothing. Key on exactly the fields that reach the
        // markup: JSON encoding means a crafted id/title/preview can never
        // collide with a different row list, and including the already
        // minute-bucketed formatted timestamp keeps a relative label from going
        // stale. The key lives on the element itself, so it cannot leak between
        // managers or survive an external `innerHTML = ''` (childElementCount
        // guards that case).
        // Include the failure flag so error -> empty/retry transitions cannot
        // be skipped by the row-key short circuit below.
        const renderKey = JSON.stringify([Boolean(this._loadFailed), visible.map(notif => [
            String(notif.id ?? ''),
            notif.read === true,
            String(notif.title ?? ''),
            String(notif.content_preview ?? ''),
            String(notif.sender_id ?? ''),
            cachedFormatTimestamp(notif.created_at),
        ])]);
        const rowsUnchanged = list._notificationRenderKey === renderKey && list.childElementCount > 0;

        if (!rowsUnchanged) {
            // Replacing innerHTML drops the container's scroll offset in real
            // browsers. Keep the reader's place: a new notification or a mark
            // read re-render should not yank the feed back to the top.
            const previousScrollTop = Number(list.scrollTop) || 0;
            // The same rebuild also detaches the focused row, and focus falls
            // back to <body>: a keyboard user who activated an unread row
            // (mark-read re-groups it into the read block) or who was arrowing
            // through rows when a gateway update rebuilt the window is
            // stranded outside the dropdown. Remember whether a row held focus
            // and its slot, then land focus on the row that slides into that
            // slot -- the refocus* convention used by the other bounded lists
            // -- or keep a focus stop on the list when no row remains. A
            // rebuild that happens while the dropdown is closed (row
            // navigation hides it before markRead re-renders) must never pull
            // focus back in.
            const active = document.activeElement;
            const hadFocus = !!(active && active.classList
                && active.classList.contains('notification-item')
                && list.contains(active));
            const focusSlot = hadFocus
                ? Array.from(list.querySelectorAll('.notification-item')).indexOf(active)
                : -1;
            // The dropdown lookup only runs on the rare rebuild that had a
            // focused row: the avatar pass below is the hot path and must keep
            // its single getElementById budget.
            const restoreFocus = () => {
                if (!hadFocus) return false;
                const dropdown = document.getElementById('notification-dropdown');
                return !dropdown || !dropdown.classList.contains('hidden');
            };
            if (visible.length === 0) {
                if (this._loadFailed) {
                    // Error is not emptiness: offer a real recovery action
                    // instead of a misleading "nothing here" message.
                    list.innerHTML = '<div class="notification-empty notification-error" role="alert"><p>Could not load notifications.</p><button type="button" class="btn btn-secondary notification-retry" aria-label="Retry loading notifications">Retry</button></div>';
                    const retry = list.querySelector('.notification-retry');
                    retry?.addEventListener('click', () => { void this.loadNotifications(); });
                } else {
                    list.innerHTML = '<div class="notification-empty">No notifications yet</div>';
                }
                list._notificationRenderKey = renderKey;
                list.scrollTop = previousScrollTop;
                if (restoreFocus()) {
                    // The focused row was dropped with the feed: keep a focus
                    // stop on the scroll region rather than <body>.
                    if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                    list.focus();
                }
                return;
            }

            const escAttr = cachedEscapeAttribute;
            const escText = cachedEscapeHtml;

            list.innerHTML = visible.map(notif => {
                const safeId = escAttr(notif.id);
                const title = notif.title || 'New notification';
                const preview = notif.content_preview || '';
                const time = cachedFormatTimestamp(notif.created_at);
                // Unread state was conveyed only visually (the .unread
                // background, the bolder title and the ::after dot in
                // header.css): a role="button" row with no accessible
                // name for its state left assistive-tech users unable to
                // tell unread rows from read ones. Name the state
                // explicitly, keeping the title/preview/time that the
                // name-from-content previously supplied, since an
                // explicit aria-label overrides the whole subtree. Each
                // part goes through the attribute escaper on its own, so
                // a quote-bearing title cannot break out of the label.
                const labelParts = [escAttr(title)];
                if (preview) labelParts.push(escAttr(preview));
                if (time) labelParts.push(escAttr(time));
                labelParts.push(notif.read ? 'read' : 'unread');
                const accessibleLabel = labelParts.join(', ');
                return `
            <div class="notification-item ${notif.read ? '' : 'unread'}" data-id="${safeId}" role="button" tabindex="0" aria-label="${accessibleLabel}">
                <div class="notification-avatar" id="notif-avatar-${safeId}"></div>
                <div class="notification-content">
                    <div class="notification-title">${escText(title)}</div>
                    <div class="notification-preview">${escText(preview)}</div>
                    <div class="notification-time">${escText(time)}</div>
                </div>
            </div>
        `; }).join('');
            list._notificationRenderKey = renderKey;
            list.scrollTop = previousScrollTop;

            // Bind handlers only on freshly built rows. On a skipped render the
            // old nodes (and their listeners) are still mounted, so rebinding
            // here would stack duplicate listeners on every identical packet.
            list.querySelectorAll('.notification-item').forEach(item => {
                const open = () => {
                    const id = item.dataset.id;
                    const notif = this.notifications.find(
                        (n) => String(n.id) === String(id)
                    );
                    if (this._navigateFromNotification(notif)) {
                        // Closing the dropdown mirrors every other channel
                        // switch; the markRead below still runs so the badge
                        // count stays honest.
                        const dropdown = document.getElementById('notification-dropdown');
                        if (dropdown) {
                            dropdown.classList.add('hidden');
                            document.getElementById('notifications-btn')?.setAttribute('aria-expanded', 'false');
                            // This close path bypasses setupUI's
                            // closeDropdown, so drop the Back guard here
                            // too; the guard leaves the navigation entry
                            // pushed by _navigateFromNotification above
                            // untouched and skips its stale marker on Back.
                            unregisterHistoryDismiss('notification-dropdown');
                        }
                    }
                    this.markRead(id);
                };
                item.addEventListener('click', open);
                item.addEventListener('keydown', (e) => {
                    // The bell advertises a menu-like popup (aria-haspopup),
                    // so rows answer the standard menu keys too: arrows step
                    // between rows and Home/End jump to the edges. Without
                    // this, reaching a later notification meant tabbing
                    // through every row in between. Clamp at the edges
                    // instead of wrapping: the feed can hold 30 rows in a
                    // scroll viewport, so wrapping would jump focus across
                    // the whole list.
                    if (e.key === 'ArrowDown' || e.key === 'ArrowUp'
                        || e.key === 'Home' || e.key === 'End') {
                        e.preventDefault();
                        const items = Array.from(list.querySelectorAll('.notification-item'));
                        const index = items.indexOf(item);
                        if (index < 0) return;
                        let next;
                        if (e.key === 'ArrowDown') next = Math.min(items.length - 1, index + 1);
                        else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
                        else if (e.key === 'Home') next = 0;
                        else next = items.length - 1;
                        if (next !== index) items[next].focus();
                        return;
                    }
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    open();
                });
            });

            if (restoreFocus()) {
                const items = Array.from(list.querySelectorAll('.notification-item'));
                const target = items[Math.min(Math.max(focusSlot, 0), items.length - 1)];
                if (target) {
                    target.focus();
                } else {
                    if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                    list.focus();
                }
            }
        }

        // Avatars are idempotent (the loader dedupes by url), so refreshing them
        // keeps a lazily-loaded avatar current without re-parsing the row markup.
        // This runs on EVERY add/mark/load, so resolving each of up to 30 rows
        // with its own full-document getElementById made a single render do N
        // DOM scans. Index the current avatar elements once and resolve ids via
        // O(1) Map lookups instead. The index is local to this call (never kept
        // at module scope), so swapping the container or account cannot leave a
        // stale element in the lookup. Keying on the raw id text also keeps the
        // constant selector free of server-controlled input: an id like
        // `x"],[id="..."` can no longer widen a query, and first-match semantics
        // match getElementById when ids are duplicated.
        const AVATAR_ID_PREFIX = 'notif-avatar-';
        const avatarsById = new Map();
        const avatarEls = document.querySelectorAll('[id^="notif-avatar-"]');
        for (let i = 0; i < avatarEls.length; i++) {
            const rawId = avatarEls[i].id.slice(AVATAR_ID_PREFIX.length);
            if (!avatarsById.has(rawId)) avatarsById.set(rawId, avatarEls[i]);
        }
        visible.forEach(notif => {
            const avatarEl = avatarsById.get(String(notif.id));
            if (avatarEl && typeof renderAvatar === 'function') {
                try {
                    window.renderAvatar(avatarEl, { id: notif.sender_id, username: notif.title });
                } catch (err) {
                    console.warn('Failed to render avatar for notification:', err);
                }
            }
        });
    },
    
    updateBadge() {
        syncNotificationFeedOwner();
        const badge = document.getElementById('notification-badge');
        if (!badge) return;
        
        // The visible count caps at "99+", but assistive tech needs the exact
        // number. Name the badge itself (role=img lives in app.html) on every
        // path, including the hidden/zero state, so the accessible name can
        // never go stale while the visible chip still shows a count.
        const unread = this.unreadCount;
        // loadNotifications() re-runs on reconnect/focus/poll and duplicate
        // gateway frames re-enter addServerNotification(); both repaint this
        // badge with an identical unread count. The chip is a pure function of
        // that count, so skip all three writes when an identical repaint finds
        // the live node still painted. The key lives on the element so a
        // rebuilt badge cannot reuse it; cleared text, a cleared label or a
        // flipped hidden class forces a full repaint.
        const visibleText = unread > 0 ? (unread > 99 ? '99+' : unread) : '0';
        const label = `${unread} unread notification${unread === 1 ? '' : 's'}`;
        const hidden = unread <= 0;
        const signature = JSON.stringify([String(visibleText), label, hidden]);
        if (badge._badgeRenderKey === signature
            && badge.textContent === String(visibleText)
            && badge.getAttribute('aria-label') === label
            && badge.classList.contains('hidden') === hidden) return;
        badge._badgeRenderKey = signature;
        badge.setAttribute('aria-label', `${unread} unread notification${unread === 1 ? '' : 's'}`);
        if (unread > 0) {
            badge.textContent = unread > 99 ? '99+' : unread;
            badge.classList.remove('hidden');
        } else {
            badge.textContent = '0';
            badge.classList.add('hidden');
        }

        if (typeof updateTotalUnreadBadge === 'function') {
            updateTotalUnreadBadge();
        }
    },
    
    async markRead(notificationId) {
        // The feed is reused across same-tab account switches. Capture its
        // owner before the round-trip so a response that lands after a switch
        // cannot decrement the new account's unread count or repaint its feed.
        const owner = syncNotificationFeedOwner();
        const notif = this.notifications.find(n => String(n.id) === String(notificationId));
        // The server row is confirmed before the local flag flips.
        // PlexiAPI.request *resolves* with ``{error}`` rather than throwing,
        // so the await has to be inspected: an unchecked call left the row
        // read (and the badge lowered) when the server refused, and the next
        // load brought the notification back unread. The old rollback could
        // not repair that -- it treated a call that never mutated anything as
        // if it had, so a failure marked an already-read row unread and *raised*
        // the count.
        if (notif && notif.server) {
            let result;
            try {
                result = await PlexiAPI.request(
                    'PUT',
                    `/users/@me/notifications/${String(notificationId).replace(/^srv-/, '')}/read`
                );
            } catch (err) {
                console.warn('Failed to mark notification read:', err);
                return;
            }
            if (result && result.error) {
                console.warn('Failed to mark notification read:', result.error);
                return;
            }
        }
        // Drop the outcome once the feed belongs to a different account.
        if (owner !== syncNotificationFeedOwner()) return;
        if (notif && !notif.read) {
            notif.read = true;
            this.unreadCount = Math.max(0, this.unreadCount - 1);
            this._saveLocal();
            this.updateBadge();
            this.renderNotifications();
        }
    },
    
    async markAllRead() {
        // The write is async; without this guard an impatient double-click (or
        // a slow network) fires the same `read-all` request twice and the
        // button gives no visual acknowledgement until it settles. Collapse
        // concurrent calls and expose an in-progress state for the duration.
        if (this._markingAllRead) return;
        // Capture the feed owner before the write: the read-all request was
        // sent for this account, so its response must not clear the rows,
        // badge or storage mirror of an account that signed in meanwhile.
        const owner = syncNotificationFeedOwner();
        this._markingAllRead = true;
        const btn = document.getElementById('mark-all-read-btn');
        if (btn) {
            btn.disabled = true;
            if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-busy', 'true');
        }
        try {
            const hadUnread = this.notifications.some(n => !n.read);
            // What this request covers: the rows present when it was issued.
            // A NOTIFICATION_CREATE can land while the PUT is in flight, and
            // addNotification() already counted it -- the server never marked
            // that row read. Clearing the whole feed here hid a fresh unread
            // notification, persisted it as read, and left the badge
            // disagreeing with the server's total_unread on the next load.
            // Only the covered rows are confirmed by this response; a
            // gateway all-read update clears the arrivals if the server did
            // process them too.
            const coveredIds = new Set(this.notifications.map(n => String(n.id)));
            // Same rule as markRead: only clear the badge once the server has
            // confirmed. An unchecked await cleared every row locally even when
            // the request failed, so the unread rows vanished until the next load.
            let result;
            // Both failure branches below announce an error toast: a refused or
            // thrown read-all used to be console-only, so the button's aria-busy
            // cleared and screen-reader users got no indication their action
            // failed. 'error' maps to role=alert / aria-live=assertive on every
            // in-app toast surface, so the failure reaches assistive tech.
            try {
                result = await PlexiAPI.request('PUT', '/users/@me/notifications/read-all');
            } catch (err) {
                console.warn('Failed to mark all read:', err);
                this.showInAppNotification('Failed to mark all notifications as read', 'error');
                return;
            }
            if (result && result.error) {
                console.warn('Failed to mark all read:', result.error);
                this.showInAppNotification('Failed to mark all notifications as read', 'error');
                return;
            }
            // The signed-in account changed while the request was in flight:
            // the new account's rows were never marked read on the server.
            if (owner !== syncNotificationFeedOwner()) return;
            this.notifications.forEach(n => {
                if (coveredIds.has(String(n.id))) n.read = true;
            });
            // Keep counting anything that arrived while the request was in
            // flight: the server-authoritative read-all cleared everything it
            // knew about, and the remaining unread rows are the arrivals.
            this.unreadCount = this.notifications.filter(n => !n.read).length;
            this._saveLocal();
            this.updateBadge();
            this.renderNotifications();
            if (hadUnread) {
                window.showToast('All notifications marked as read', 'success');
            }
        } finally {
            // Always release the guard and the button, including on a refused
            // or thrown request, so a later click still works.
            this._markingAllRead = false;
            if (btn) {
                btn.disabled = false;
                if (typeof btn.removeAttribute === 'function') btn.removeAttribute('aria-busy');
            }
        }
    },

    // Live browser notifications, keyed by `tag` (unique synthetic key when
    // no tag was supplied). Bounded by MAX_ACTIVE_BROWSER_NOTIFICATIONS below.
    _activeBrowserNotifications: new Map(),
    _browserNotifSeq: 0,
    _maxActiveBrowserNotifications: MAX_ACTIVE_BROWSER_NOTIFICATIONS,

    // Close one tracked notification, cancel its timer and drop its entry.
    // Idempotent: an already-evicted/expired key is a no-op.
    _closeBrowserNotification(key) {
        const entry = this._activeBrowserNotifications.get(key);
        if (!entry) return;
        clearTimeout(entry.timer);
        try { entry.notification.close(); } catch { /* already closed by browser */ }
        this._activeBrowserNotifications.delete(key);
    },

    // Show browser notification. ``target`` (optional) carries the source
    // { channel_id, message_id, link } so a click can navigate (F10).
    showBrowserNotification(title, body, icon = null, tag = null, target = null) {
        // `Notification` is missing in some webviews and older iOS Safari, and
        // in any page served over plain http off-localhost. Touching it
        // unguarded threw a ReferenceError on every incoming message, which
        // also aborted the caller before the in-app path ran.
        if (!this.browserEnabled) return;
        if (typeof window.Notification === 'undefined') return;
        if (window.Notification.permission !== 'granted') return;
        if (document.hasFocus()) return; // Don't show if window is focused
        
        const options = {
            body: body,
            icon: icon || '/static/img/icon.png',
            badge: '/static/img/badge.png',
            tag: tag, // Prevents duplicate notifications
            renotify: true,
            requireInteraction: false,
            data: { link: target?.link ?? null }
        };
        
        try {
            // One key per logical notification. A replay with the same tag
            // replaces (and closes) the previous overlay instead of stacking a
            // second one, so duplicate gateway frames cannot spam the user.
            const key = tag != null
                ? String(tag)
                : `__anon__${++this._browserNotifSeq}`;
            this._closeBrowserNotification(key);

            // Hard cap on live notifications AND their close timers. Without
            // it a flood of distinct tags grows this map (and the timer heap)
            // without bound; evict the oldest first so the newest stays visible.
            while (this._activeBrowserNotifications.size >= this._maxActiveBrowserNotifications) {
                const oldest = this._activeBrowserNotifications.keys().next().value;
                if (oldest === undefined) break;
                this._closeBrowserNotification(oldest);
            }

            const notification = new Notification(title, options);
            const timer = setTimeout(() => this._closeBrowserNotification(key), 5000);
            this._activeBrowserNotifications.set(key, { notification, timer });

            const navTarget = target;
            notification.onclick = () => {
                window.focus();
                // F10: a click must land on the source, not just focus the
                // app — same seam as in-app notification items.
                this._navigateFromNotification({
                    channel_id: navTarget?.channel_id ?? null,
                    message_id: navTarget?.message_id ?? null,
                    link: navTarget?.link ?? options.data?.link,
                });
                this._closeBrowserNotification(key);
            };
        } catch (err) {
            console.warn('Failed to show notification:', err);
        }
    },
    
    // Show in-app toast notification
    showInAppNotification(message, type = 'info') {
        // In a browser `window` is `globalThis`, but a few harnesses/embeddings
        // publish the toast helper only on the global object. Accept either
        // bridge so the failure announcement is never silently dropped.
        const bridge = window.showToast || globalThis.showToast;
        if (typeof bridge === 'function') bridge(message, type);
    },
    
    // Play notification sound
    playSound(type = 'message') {
        if (!this.soundEnabled) return;

        const sound = this.sounds[type];
        if (sound && typeof sound.tone === 'number') {
            this._playTone(sound.tone);
        } else if (sound) {
            sound.currentTime = 0;
            sound.volume = 0.5;
            sound.play().catch(() => {}); // Ignore autoplay errors
        }
    },

    // F10: route a notification click to its source. Returns true when a
    // navigation target exists; the canonical seams (window.selectChannel /
    // window.scrollToMessage) are used so behavior matches search-result
    // jumps and channel switches everywhere else in the app.
    _navigateFromNotification(notif) {
        if (!notif) return false;
        const channelId = notif.channel_id || this._channelFromLink(notif.link);
        const messageId = notif.message_id || this._messageFromLink(notif.link);
        if (!channelId) return false;
        if (typeof window.selectChannel !== 'function') return false;
        Promise.resolve(window.selectChannel(channelId))
            .then(() => {
                if (messageId && typeof window.scrollToMessage === 'function') {
                    window.scrollToMessage(messageId);
                }
            })
            .catch(() => {});
        return true;
    },
    
    // Muted channels/conversations (stored in localStorage)
    mutedChannels: new Set(),

    // Expiry (ms since epoch) for timed server mutes, keyed by channel id.
    // In-memory only: the server override is the source of truth and the
    // channel list re-stamps it via syncChannelMute() on load. Legacy
    // locally-stored mutes have no entry here and read as indefinite.
    mutedChannelUntil: {},

    loadMutedChannels() {
        // Always start empty. Switch accounts to a user who has never muted a
        // channel and there is nothing stored under their key -- without this
        // reset the previous user's in-memory mutes carried straight over.
        this.mutedChannels = new Set();
        this.mutedChannelUntil = {};
        try {
            const stored = localStorage.getItem(this._mutedStorageKey());
            if (stored) {
                const parsed = JSON.parse(stored);
                // Keep read/parse defensive: a tampered or corrupt entry must
                // not grow an unbounded set of non-string ids.
                this.mutedChannels = new Set(
                    (Array.isArray(parsed) ? parsed : []).slice(-200).map(String)
                );
            }
        } catch (e) {
            console.warn('Failed to load muted channels:', e);
        }
    },

    saveMutedChannels() {
        try {
            // Cap the persisted list: a long-lived profile that has visited
            // many channels must not accumulate an unbounded mute map.
            localStorage.setItem(
                this._mutedStorageKey(),
                JSON.stringify([...this.mutedChannels].slice(-200))
            );
            return true;
        } catch (e) {
            console.warn('Failed to save muted channels:', e);
            return false;
        }
    },

    /** Announce a mute-toggle outcome through the shared toast bridge. */
    _announceChannelMute(channelId, muted, ok) {
        const bridge = (typeof window !== 'undefined' && window.showToast)
            ? window.showToast
            : (typeof globalThis.showToast === 'function' ? globalThis.showToast : null);
        if (typeof bridge !== 'function') return;
        const label = `Channel ${channelId} notifications`;
        if (!ok) {
            bridge(`${label} could not be saved on this device`, 'error');
            return;
        }
        bridge(`${label} ${muted ? 'muted' : 'unmuted'}`, 'success');
    },

    /** Mirror the stored mute state onto a control's AT-visible state. */
    syncChannelMuteControl(control, channelId) {
        if (!control || typeof control.setAttribute !== 'function') return false;
        const muted = this.isChannelMuted(channelId);
        control.setAttribute('aria-pressed', String(muted));
        control.setAttribute('aria-label', `${muted ? 'Unmute' : 'Mute'} channel ${channelId} notifications`);
        return muted;
    },

    muteChannel(channelId, mutedUntil = null) {
        const id = String(channelId);
        const previous = this.isChannelMuted(id);
        const previousUntil = this.getChannelMutedUntil(id);
        this.mutedChannels.add(id);
        const until = Number(mutedUntil);
        if (Number.isFinite(until) && until > 0) {
            this.mutedChannelUntil[id] = until;
        } else {
            delete this.mutedChannelUntil[id];
        }
        if (!this.saveMutedChannels()) {
            // A refused write must not leave a switch showing a value that was
            // never stored, and the revert must be announced, not silent.
            if (!previous) this.mutedChannels.delete(id);
            if (previousUntil) this.mutedChannelUntil[id] = previousUntil;
            else delete this.mutedChannelUntil[id];
            this._announceChannelMute(id, previous, false);
            return previous;
        }
        this._announceChannelMute(id, true, true);
        return true;
    },

    unmuteChannel(channelId) {
        const id = String(channelId);
        const previous = this.isChannelMuted(id);
        const previousUntil = this.getChannelMutedUntil(id);
        this.mutedChannels.delete(id);
        delete this.mutedChannelUntil[id];
        if (!this.saveMutedChannels()) {
            if (previous) this.mutedChannels.add(id);
            if (previousUntil) this.mutedChannelUntil[id] = previousUntil;
            this._announceChannelMute(id, previous, false);
            return previous;
        }
        this._announceChannelMute(id, false, true);
        return false;
    },

    /**
     * Silently mirror a server-reported mute state (no toast, no local
     * storage write): used after the notification-settings API answers
     * and when a channel list payload stamps notification_muted*.
     * Returns the effective muted state.
     */
    syncChannelMute(channelId, muted, mutedUntil = null) {
        if (channelId === null || channelId === undefined) return false;
        const id = String(channelId);
        const until = Number(mutedUntil);
        const hasUntil = Number.isFinite(until) && until > 0;
        if (muted && (!hasUntil || until > Date.now())) {
            this.mutedChannels.add(id);
            if (hasUntil) this.mutedChannelUntil[id] = until;
            else delete this.mutedChannelUntil[id];
            return true;
        }
        this.mutedChannels.delete(id);
        delete this.mutedChannelUntil[id];
        return false;
    },

    getChannelMutedUntil(channelId) {
        const until = this.mutedChannelUntil?.[String(channelId)];
        return Number.isFinite(until) && until > 0 ? until : null;
    },

    isChannelMuted(channelId) {
        const id = String(channelId);
        if (!this.mutedChannels.has(id)) return false;
        const until = this.getChannelMutedUntil(id);
        if (until !== null && until <= Date.now()) {
            // Timed mute lapsed: drop it so suppression and badges stop.
            this.mutedChannels.delete(id);
            delete this.mutedChannelUntil[id];
            return false;
        }
        return true;
    },

    toggleChannelMute(channelId, control) {
        const id = String(channelId);
        if (this.isChannelMuted(id)) {
            this.unmuteChannel(id);
        } else {
            this.muteChannel(id);
        }
        const applied = this.isChannelMuted(id);
        this.syncChannelMuteControl(control, id);
        return applied;
    },

    // Handle new message notification
    onNewMessage(message) {
        // Don't notify for own messages (String() coerce: the READY user
        // object may carry a numeric id while payloads are always strings)
        if (String(message.author_id) === String(AppState.currentUser?.id)) return;
        
        // Don't notify if viewing the same channel and window is focused
        if (AppState.currentChannel?.id === message.channel_id && document.hasFocus()) return;
        
        // Don't notify if channel is muted
        if (this.isChannelMuted(message.channel_id)) return;
        
        const authorName = message.author_username || 'Someone';
        const preview = (message.content || '').substring(0, 100);
        
        // Get context info (server/channel name)
        let context = '';
        if (AppState.servers) {
            for (const server of AppState.servers) {
                if (AppState.channels[server.id]) {
                    const channel = AppState.channels[server.id].find(c => String(c.id) === String(message.channel_id));
                    if (channel) {
                        context = ` [${server.name} #${channel.name}]`;
                        break;
                    }
                }
            }
        }
        
        // Check if mentioned (ids coerced to String on both sides; server
        // now sends message.mentions as an array of string user ids)
        const myId = String(AppState.currentUser?.id);
        const isMentioned = message.content?.includes(`<@${AppState.currentUser?.id}>`) ||
                          Array.isArray(message.mentions) &&
                          message.mentions.map(String).includes(myId);
        
        const avatarUrl = typeof window.getAvatarUrl === 'function' ? window.getAvatarUrl(message.author_id) : null;

        const mentionTarget = {
            channel_id: message.channel_id ?? null,
            message_id: message.id ?? null,
        };

        if (isMentioned) {
            this.showBrowserNotification(
                `${authorName} mentioned you${context}`,
                preview,
                avatarUrl,
                `mention-${message.id}`,
                mentionTarget
            );
            this.playSound('mention');
        } else {
            this.showBrowserNotification(
                `${authorName}${context}`,
                preview,
                avatarUrl,
                `message-${message.id}`,
                mentionTarget
            );
            this.playSound('message');
        }

        // The notification center is server-authoritative. MESSAGE_CREATE
        // may still produce browser alerts, but must not create a second
        // local unread notification.
    },
    
    // Handle friend request notification
    onFriendRequest(data) {
        const username = data.username || 'Someone';
        const avatarUrl = typeof window.getAvatarUrl === 'function' ? window.getAvatarUrl(data.user_id) : null;
        
        this.showBrowserNotification(
            'New Friend Request',
            `${username} sent you a friend request`,
            avatarUrl,
            `friend-${data.user_id}`
        );
        this.playSound('message');
        this.showInAppNotification(`${username} sent you a friend request`, 'info');
        this.addNotification({
            id: 'friend-' + data.user_id,
            type: 'friend',
            title: 'New Friend Request',
            content_preview: `${username} sent you a friend request`,
            sender_id: data.user_id,
            read: false,
            created_at: Date.now()
        });
    },
    
    // Settings
    setSoundEnabled(enabled) {
        this.soundEnabled = enabled;
        // Safari's private mode and a full quota both throw on write; the
        // setting still applies to this session, it just will not persist.
        try {
            localStorage.setItem('plexichat-sound-enabled', enabled);
        } catch (err) {
            console.warn('Failed to persist sound setting:', err);
        }
    },
    
    setBrowserEnabled(enabled) {
        this.browserEnabled = enabled;
        try {
            localStorage.setItem('plexichat-browser-notif', enabled);
        } catch (err) {
            console.warn('Failed to persist notification setting:', err);
        }
        if (!enabled) return;
        if (typeof window.Notification === 'undefined') return;
        if (this.permission !== 'default') return;
        window.Notification.requestPermission()
            .then((p) => { this.permission = p; })
            .catch((err) => console.warn('Notification permission request failed:', err));
    }
};
window.NotificationManager = NotificationManager;

if (!window.PLEXICHAT_NOTIFICATIONS_READY) {
    window.PLEXICHAT_NOTIFICATIONS_READY = true;
    document.addEventListener('DOMContentLoaded', () => {
        NotificationManager.init();
    });
}
