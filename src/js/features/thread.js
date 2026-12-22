
import { escapeAttribute, escapeHtml } from '../ui/sanitize.js';
import { openModal, closeModal } from '../ui/modal.js';
import { registerHistoryDismiss, unregisterHistoryDismiss } from '../ui/history-dismiss.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';
// Windowed rendering for the server-controlled thread list. A channel can
// accumulate an arbitrary number of threads; mounting one row (and two
// listeners) per entry made opening the threads pane a DOM/CPU DoS. Exposes
// window.BoundedList, which caps mounted rows regardless of list length.
import '../ui/bounded-list.js';
// The archived/active filter toggle mirrors its applied selection into
// aria-pressed (see thread-archived-aria.js) so assistive tech can tell
// which thread list is currently shown, including after a pane reopen.
import { setArchivedPressed } from './thread-archived-aria.js';
// UX-148: BoundedList only re-derives tab stops for role="option" rows,
// so windowed thread rows (role="button") must derive theirs from the
// active thread id on both render and selection.
import { threadItemTabIndex, setThreadListTabStops } from './thread-roving-tabindex.js';

// Thread names, ids, states, author names, message bodies and API error
// strings are all server-controlled and land in the innerHTML templates
// below. Use the statically imported escapers, never the mutable
// `window.escapeHtml` / `window.escapeAttribute` bridges: a clobbered bridge
// (DOM clobbering or another script) can be replaced with an identity
// function, turning every one of those templates into a stored-XSS sink.

// --- Slowmode (legacy) ---
export async function showThreadSlowmodeDialog(channelOrThreadId) {
    const isChannel = AppState.currentServer && AppState.channels[AppState.currentServer.id]?.some(
        c => String(c.id) === String(channelOrThreadId)
    );
    let currentMs = 0;
    if (isChannel) {
        const current = await PlexiAPI.getChannelSlowmode(channelOrThreadId);
        currentMs = current?.slowmode_seconds ? current.slowmode_seconds * 1000 : 0;
    } else {
        const current = await PlexiAPI.getThreadSlowmode(channelOrThreadId);
        currentMs = current?.slowmode?.interval_ms || 0;
    }
    const intervals = [
        { label: 'Off', ms: 0 },
        { label: '5 seconds', ms: 5000 },
        { label: '10 seconds', ms: 10000 },
        { label: '30 seconds', ms: 30000 },
        { label: '1 minute', ms: 60000 },
        { label: '5 minutes', ms: 300000 },
        { label: '15 minutes', ms: 900000 },
        { label: '1 hour', ms: 3600000 },
    ];
    const items = intervals.map(i => ({
        label: i.label,
        icon: i.ms === currentMs ? 'check' : undefined,
        action: `slowmode_${i.ms}`,
        handler: async () => {
            let result;
            if (isChannel) result = await PlexiAPI.setChannelSlowmode(channelOrThreadId, Math.floor(i.ms / 1000));
            else result = await PlexiAPI.setThreadSlowmode(channelOrThreadId, i.ms);
            if (result.error) window.showToast('Failed: ' + result.error.message, 'error');
            else window.showToast(`Slowmode set to ${i.label}`, 'success');
        }
    }));
    if (typeof ContextMenu !== 'undefined') ContextMenu.show(window.innerWidth / 2 - 100, window.innerHeight / 2 - 100, items);
}

// --- Full Threads UI ---
const _threadsCache = {}; // channelId -> threads[]
let _activeThreadId = null;

// Applied archived/active selection for the threads pane. Module-scoped (not
// per-open, not element-local) so the toggle listener and the reopen reset read
// and write the SAME value: the pane element and its listener are built only on
// the first open and reused on every later one. showThreadsPane() always loads
// the ACTIVE list, so leaving this set to "archived" across a close/reopen made
// the button still read "Show active" while active rows were mounted — and the
// next click hit the stale "back to active" branch instead of loading archived.
let threadsShowArchived = false;

// The thread list is private per-user content: thread names (including private
// threads), ids, states and message counts. Both the module-level cache above
// and its AppState.threads mirror are keyed ONLY by channel id, so an in-tab
// account switch leaves user A's thread rows mounted for user B. The storage
// / API layers below are credential-scoped, but these two in-memory copies are
// not. Track the owner of the in-memory cache and drop it on identity change.
let _threadsCacheOwner = undefined;

function threadCacheOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id;
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/**
 * Fail-closed account-switch seam for the in-memory thread cache.
 * reconcileUserScopedCache() (app/lifecycle.js) calls this on a reconcile; the
 * cache accessors also call it so a stale thread list is never served even if
 * the canonical switch hook was bypassed. A window seam avoids an import cycle.
 * @returns {string} the owner whose thread cache is now current
 */
export function syncThreadCacheOwner() {
    const owner = threadCacheOwner();
    if (owner === _threadsCacheOwner) return owner;
    const hadOwner = _threadsCacheOwner !== undefined;
    _threadsCacheOwner = owner;
    // First observation (module load / bare pre-boot render): the cache is
    // empty, so only an actual *change* of owner drops state — otherwise a
    // render before boot could wipe a list a caller had just fetched.
    if (!hadOwner) return owner;

    for (const key of Object.keys(_threadsCache)) delete _threadsCache[key];
    _activeThreadId = null;
    try {
        const state = globalThis.AppState || globalThis.window?.AppState;
        if (state) state.threads = undefined;
    } catch { /* state not available in this context */ }
    return owner;
}
if (typeof window !== 'undefined') window.syncThreadCacheOwner = syncThreadCacheOwner;

/** Diagnostics seam: current cache owner and live entry count. */
export function getThreadCacheStats() {
    return {
        owner: _threadsCacheOwner,
        channels: Object.keys(_threadsCache).length,
        activeThreadId: _activeThreadId,
    };
}

// The thread pane and drawer are overlays, not navigation. Both used to open
// without moving focus and close by removing `.open`, leaving focus stranded on
// a row (or on the close button of a now-hidden panel). Remember the element
// that was focused on open and hand focus back to it on close -- the same
// pattern the feature modals use. Captured per open because the pane/drawer
// elements are built once and reused.
let _threadPaneOpener = null;
let _threadDrawerOpener = null;

function rememberOpener(element) {
    // Never hand focus back to a control that lived inside the panel we are
    // about to hide (e.g. reopening from a control in the drawer itself).
    if (!element || element === document.body || element.nodeType !== 1) return null;
    return element;
}

function restoreOpener(element) {
    if (element && typeof element.focus === 'function' && document.contains(element)) {
        element.focus();
    }
}

function focusThreadComposer(drawer) {
    const input = drawer?.querySelector('#thread-input');
    if (input && typeof input.focus === 'function') input.focus();
}

function closeThreadDrawer(drawer, { restoreFocus = true } = {}) {
    if (!drawer) return;
    drawer.classList.remove('open');
    unregisterHistoryDismiss('thread-drawer');
    const opener = _threadDrawerOpener;
    _threadDrawerOpener = null;
    if (restoreFocus) restoreOpener(opener);
}

// The threads LIST pane is the same kind of overlay as the detail drawer
// above, but it never registered with the history-dismiss guard: on mobile
// (where the pane is a fixed overlay, see thread-panel-mobile-chrome-css)
// browser/Android Back navigated the channel underneath instead of closing
// the pane, while Back on an open detail drawer closed it. Route the pane's
// only close path through here so Back, the close button and a reopen all
// share one unregister + focus-restore sequence, mirroring closeThreadDrawer.
function closeThreadsPane(pane, { restoreFocus = true } = {}) {
    if (!pane) return;
    pane.classList.remove('open');
    unregisterHistoryDismiss('threads-pane');
    const opener = _threadPaneOpener;
    _threadPaneOpener = null;
    if (restoreFocus) restoreOpener(opener);
}

/**
 * Navigation seam: close both thread overlays without restoring focus to
 * their openers. Both panels are per-channel — the pane lists the channel
 * that was current when it opened, and the drawer's reply/join/archive
 * actions target _activeThreadId, a thread of the outgoing channel's
 * message — but both are appended outside the messages container a channel
 * switch repaints, so nothing else closed them: a programmatic switch
 * (deep link, popstate, notification/bookmark navigation) left the drawer
 * composing replies to the previous channel's thread over the new channel,
 * and the pane listing (and creating threads against) a stale mix. Focus
 * restoration is suppressed because the switch itself owns focus next
 * (rail activations land in the composer); the recorded openers belong to
 * the outgoing channel's rows. Exposed on window for the servers module,
 * mirroring syncThreadCacheOwner, to avoid an import cycle.
 */
export function closeThreadPanels() {
    if (typeof document === 'undefined') return;
    const drawer = document.getElementById('thread-drawer');
    if (drawer?.classList?.contains('open')) {
        closeThreadDrawer(drawer, { restoreFocus: false });
    }
    const pane = document.getElementById('threads-pane');
    if (pane?.classList?.contains('open')) {
        closeThreadsPane(pane, { restoreFocus: false });
    }
    _activeThreadId = null;
}
if (typeof window !== 'undefined') window.closeThreadPanels = closeThreadPanels;

// Join/Leave were two always-enabled buttons with no state cue: the panel
// never said whether the user followed the thread and Join produced no visible
// change. Mirror membership in the controls (only one is actionable) so the
// pair behaves as one toggle.
function setThreadMembership(drawer, joined) {
    if (!drawer) return;
    const isJoined = Boolean(joined);
    const join = drawer.querySelector('button#thread-join-btn');
    const leave = drawer.querySelector('button#thread-leave-btn');
    if (join) {
        join.hidden = isJoined;
        join.disabled = isJoined;
        join.setAttribute('aria-pressed', isJoined ? 'true' : 'false');
    }
    if (leave) {
        leave.hidden = !isJoined;
        leave.disabled = !isJoined;
        leave.setAttribute('aria-pressed', isJoined ? 'true' : 'false');
    }
}

// The Join/Leave pair is one async toggle. Both controls are disabled and
// marked aria-busy for the whole request so the round trip is visible, and a
// single in-flight flag rejects a second click (a fast double-click otherwise
// posted the same join/leave twice). followToggleEnd re-applies
// setThreadMembership on BOTH outcomes: a refusal restores the pre-request
// control (and its focus), while a success flips the pair and moves focus to
// the now-visible opposite control so it is never stranded on a hidden button.
function followToggleBegin(drawer) {
    if (!drawer || drawer._followTogglePending) return null;
    const join = drawer.querySelector('button#thread-join-btn');
    const leave = drawer.querySelector('button#thread-leave-btn');
    if (!join || !leave) return null;
    drawer._followTogglePending = true;
    const busy = {
        join,
        leave,
        joinedBefore: !leave.hidden,
        focused: document.activeElement,
    };
    for (const btn of [join, leave]) {
        btn.disabled = true;
        btn.setAttribute('aria-busy', 'true');
    }
    return busy;
}

function followToggleEnd(drawer, busy, ok, joined) {
    drawer._followTogglePending = false;
    // setThreadMembership owns hidden/disabled/aria-pressed. Reapplying it here
    // restores the correct per-role state on refusal and completes the flip on
    // success, instead of blindly re-enabling both buttons.
    setThreadMembership(drawer, ok ? joined : busy.joinedBefore);
    for (const btn of [busy.join, busy.leave]) btn.removeAttribute('aria-busy');
    if (ok) {
        const next = joined ? busy.leave : busy.join;
        if (!next.hidden && !next.disabled && typeof next.focus === 'function') next.focus();
    } else if (busy.focused === busy.join || busy.focused === busy.leave) {
        // Disabling the focused control can blur it; keep focus on the control
        // the user clicked when the server refused the action.
        busy.focused.focus();
    }
}

/**
 * Normalize a thread message timestamp to a Date.
 *
 * The API serves Unix milliseconds but older responses may use seconds, and
 * either may arrive as a digit-only string. `new Date('1718452800000')` is
 * Invalid Date while `new Date(1718452800000)` is valid, so coerce
 * digit-only strings to Number first -- otherwise every thread message with
 * a string created_at renders "Invalid Date".
 *
 * @param {number|string} ts - Unix timestamp (seconds or milliseconds).
 * @returns {Date} The normalized date.
 */
export function normalizeThreadTimestamp(ts) {
    let value = ts || 0;
    if (typeof value === 'string' && /^\d+$/.test(value)) {
        value = Number(value);
    }
    return new Date(value > 0 && value < 1e12 ? value * 1000 : value);
}

/**
 * Bounded LRU of formatted thread-message timestamps.
 *
 * `refreshThreadMessages()` re-renders up to 50 rows whenever a thread is
 * opened or a reply is sent. Every row used to call
 * `Date.prototype.toLocaleString`, which constructs a fresh Intl.DateTimeFormat
 * on each call, so an unchanged thread re-did that constructor work for all of
 * its messages on every pass. The label is a pure function of the already
 * normalized numeric stamp, so it is cached by that scalar key -- never by
 * message content, author, or any other user data. The cache is capped and LRU,
 * holds no user/session data, and locale/timezone are page-lifetime constants
 * (the same assumption as ui/format.js). `clearThreadTimestampCache()` is the
 * reset seam for the rare locale change.
 */
export const THREAD_TIMESTAMP_CACHE_CAP = 256;
export const threadTimestampCache = new Map();
export const threadTimestampStats = { hits: 0, misses: 0, evictions: 0 };

/** Diagnostics/maintenance seam: drop every cached thread timestamp label. */
export function clearThreadTimestampCache() {
    threadTimestampCache.clear();
    threadTimestampStats.hits = 0;
    threadTimestampStats.misses = 0;
    threadTimestampStats.evictions = 0;
}

/** Format a thread message timestamp, reusing a bounded cached label. */
export function formatThreadTimestamp(ts) {
    const date = normalizeThreadTimestamp(ts);
    const ms = date.getTime();
    if (!Number.isFinite(ms)) return 'Invalid Date';
    const key = String(ms);
    const hit = threadTimestampCache.get(key);
    if (hit !== undefined) {
        threadTimestampStats.hits += 1;
        threadTimestampCache.delete(key);
        threadTimestampCache.set(key, hit); // most-recently-used at the tail
        return hit;
    }
    threadTimestampStats.misses += 1;
    const label = date.toLocaleString();
    if (threadTimestampCache.size >= THREAD_TIMESTAMP_CACHE_CAP) {
        const oldest = threadTimestampCache.keys().next().value;
        if (oldest !== undefined) {
            threadTimestampCache.delete(oldest);
            threadTimestampStats.evictions += 1;
        }
    }
    threadTimestampCache.set(key, label);
    return label;
}

/**
 * Run a thread action and report its outcome.
 *
 * PlexiAPI.request resolves with ``{error}`` rather than throwing, so an action
 * that merely awaits its call reports success even when the server refused it.
 * Inspect the result first: a failure toasts and answers false, so the caller
 * can leave the UI as it was instead of advertising a change that never landed.
 *
 * @param {Promise<*>} call - The API call, already started.
 * @param {string} message - The success toast.
 * @param {string} [tone] - The success toast tone.
 * @returns {Promise<boolean>} True when the server accepted the call.
 */
async function runThreadAction(call, message, tone = 'success') {
    const result = await call;
    if (result && result.error) {
        window.showToast('Failed: ' + result.error.message, 'error');
        return false;
    }
    window.showToast(message, tone);
    return true;
}

/**
 * Fetch the active thread list and keep the failure distinguishable from an
 * empty channel.
 *
 * The pane's empty state says "No threads yet.", so a swallowed request error
 * made an offline tab or a 5xx look like an empty list. Callers that only want
 * the rows keep using fetchThreadsForChannel(); the pane uses this result to
 * paint a retryable error row instead.
 *
 * @param {string} channelId
 * @returns {Promise<{threads: Array, error?: *}>}
 */
async function fetchThreadsResult(channelId) {
    if (!channelId) return { threads: [] };
    // Never repopulate a previous account's cache: reconcile the owner before
    // the fetch below can write to _threadsCache / AppState.threads.
    syncThreadCacheOwner();
    try {
        const res = await PlexiAPI.listChannelThreads(channelId);
        if (res && res.error) return { threads: [], error: res.error };
        const list = Array.isArray(res) ? res : (res.threads || res.results || []);
        _threadsCache[String(channelId)] = list;
        // cache to AppState for live-update
        AppState.threads = AppState.threads || {};
        AppState.threads[String(channelId)] = list;
        return { threads: list };
    } catch (error) { return { threads: [], error }; }
}

export async function fetchThreadsForChannel(channelId) {
    const { threads } = await fetchThreadsResult(channelId);
    return threads;
}

export function getCachedThreads(channelId) {
    // Fail closed: a stale thread list must never be painted for a new account,
    // even if the canonical switch hook was bypassed.
    syncThreadCacheOwner();
    return _threadsCache[String(channelId)] || (AppState.threads && AppState.threads[String(channelId)]) || [];
}

export async function showThreadsPane() {
    const channelId = AppState.currentChannel?.id;
    if (!channelId) { window.showToast('Select a channel first', 'error'); return; }
    let pane = document.getElementById('threads-pane');
    if (!pane) {
        pane = document.createElement('aside');
        pane.id = 'threads-pane';
        pane.className = 'threads-pane';
        pane.setAttribute('aria-label', 'Threads');
        pane.innerHTML = `
            <div class="threads-pane-header">
                <h3>Threads</h3>
                <div style="display:flex;gap:6px">
                    <button class="icon-btn" id="threads-create-btn" title="New thread" aria-label="New thread"><i class="ph ph-plus" aria-hidden="true"></i></button>
                    <button class="icon-btn" id="threads-close-btn" title="Close" aria-label="Close"><i class="ph ph-x" aria-hidden="true"></i></button>
                </div>
            </div>
            <div id="threads-list" class="threads-list" role="region" aria-label="Thread list" tabindex="0" aria-live="polite"></div>
            <div class="threads-pane-footer"><button id="threads-archived-toggle" class="btn btn-secondary btn-sm" aria-pressed="false">Show archived</button></div>
        `;
        document.querySelector('.app-container')?.appendChild(pane);
        pane.querySelector('#threads-close-btn').addEventListener('click', () => {
            closeThreadsPane(pane);
        });
        pane.querySelector('#threads-create-btn').addEventListener('click', () => showCreateThreadModal());
        pane.querySelector('#threads-archived-toggle').addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            // The pane element and this listener outlive channel switches, so
            // resolve the channel at click time instead of closing over the
            // one that first built the pane: otherwise "Show archived" (and
            // the return to active) acted on the previous channel's list.
            const targetChannelId = AppState.currentChannel?.id;
            const showingArchived = threadsShowArchived;
            if (showingArchived) { threadsShowArchived = false; btn.dataset.mode=''; btn.textContent='Show archived'; setArchivedPressed(btn, false); renderThreadsList(targetChannelId ? getCachedThreads(targetChannelId) : []); return; }
            if (!targetChannelId) { window.showToast('Select a channel first', 'error'); return; }
            const res = await PlexiAPI.listArchivedThreads(targetChannelId);
            // The channel can change while the request is in flight; never
            // paint the old channel's archived rows into the current pane.
            if (String(AppState.currentChannel?.id) !== String(targetChannelId)) return;
            // Read the failure from the result before flipping the button, so a
            // refused request leaves the toggle (and the list) where they were.
            if (res.error) {
                window.showToast('Failed to load archived threads: ' + res.error.message, 'error');
                return;
            }
            threadsShowArchived = true;
            btn.dataset.mode='archived';
            btn.textContent='Show active';
            setArchivedPressed(btn, true);
            const list = Array.isArray(res) ? res : (res.results||[]);
            renderThreadsList(list, true);
        });
    }
    // Record who opened the pane on every open: the element and its close
    // listener are built once and reused, so a single captured opener would go
    // stale after the first close/reopen cycle.
    _threadPaneOpener = rememberOpener(document.activeElement);
    if (_threadPaneOpener && pane.contains(_threadPaneOpener)) _threadPaneOpener = null;
    pane.classList.add('open');
    // Arm the Back guard like the detail drawer does: one marker entry backs
    // the pane, so Back closes it instead of replaying the channel entry
    // underneath (listeners-shell.js consults the same guard first).
    registerHistoryDismiss('threads-pane', () => closeThreadsPane(pane));
    // The header "Threads" toggle sits outside this right-side pane in DOM
    // order. Leaving focus on it stranded keyboard users with no way into the
    // thread list and no quick way to dismiss the pane. Land focus on the
    // pane's explicit close control on open so it is immediately navigable and
    // dismissible from the keyboard. This lives in the opener, not in the
    // reused close listener, so list re-renders do not steal focus back.
    const paneCloseBtn = pane.querySelector('#threads-close-btn') ||
      pane.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (paneCloseBtn && typeof paneCloseBtn.focus === 'function') paneCloseBtn.focus();
    // The pane element and its toggle listener survive every open, but the list
    // loaded below is always the ACTIVE list. Reset the applied selection and
    // the visible toggle together so they cannot drift apart on reopen.
    threadsShowArchived = false;
    const archivedToggle = pane.querySelector('#threads-archived-toggle');
    if (archivedToggle) { archivedToggle.dataset.mode=''; archivedToggle.textContent='Show archived'; setArchivedPressed(archivedToggle, false); }
    await loadThreadsList(channelId);
}

/**
 * Load the active thread list into the pane.
 *
 * Keeps the three outcomes distinct: the request is visibly in flight, a
 * failure is a retryable error row, and only a settled empty result reaches
 * renderThreadsList()'s "No threads yet." copy. A response for a channel that
 * is no longer open is dropped, matching the archived toggle.
 *
 * @param {string} channelId
 * @param {HTMLElement} [listEl]
 */
async function loadThreadsList(channelId, listEl = document.getElementById('threads-list')) {
    if (!listEl) return;
    listEl.innerHTML = '<div class="empty-state"><p>Loading threads…</p></div>';
    const result = await fetchThreadsResult(channelId);
    if (String(AppState.currentChannel?.id) !== String(channelId)) return;
    if (result.error) { renderThreadsLoadError(channelId, listEl); return; }
    renderThreadsList(result.threads);
}

/**
 * Paint the failed-load row with an in-place Retry control.
 *
 * The list is already a polite live region, so the new copy is announced
 * without an assertive alert. Retry re-runs loadThreadsList() and parks focus
 * on whatever survives the re-render (the fresh Retry control after another
 * failure, the list region after success), never on <body>.
 *
 * @param {string} channelId
 * @param {HTMLElement} [listEl]
 */
function renderThreadsLoadError(channelId, listEl = document.getElementById('threads-list')) {
    if (!listEl) return;
    window.BoundedList.dispose(listEl);
    listEl.innerHTML = '<div class="empty-state"><p>Could not load threads.</p><p class="threads-empty-hint">Check your connection and try again.</p><button type="button" class="btn btn-secondary btn-sm threads-list-retry">Retry</button></div>';
    const retry = listEl.querySelector('.threads-list-retry');
    retry?.addEventListener('click', async () => {
        // The row belongs to the channel that was open when it failed; if the
        // user switched away, retrying must not repaint or move focus there.
        if (String(AppState.currentChannel?.id) !== String(channelId)) return;
        await loadThreadsList(channelId, listEl);
        const next = listEl.querySelector('.threads-list-retry') || listEl;
        next?.focus?.();
    });
}

export function renderThreadsList(threads, archived=false) {
    const el = document.getElementById('threads-list');
    if (!el) return;
    if (!threads || threads.length===0) {
        window.BoundedList.dispose(el);
        // Say what the empty list means and where the matching action lives:
        // the create button is in the pane header, the archive button in the
        // thread drawer. A bare "No archived threads" left the user with no
        // way to tell an empty filter from an empty channel.
        const empty = archived
            ? '<p>No archived threads.</p><p class="threads-empty-hint">Archived threads are hidden from the active list. Archive a thread from its drawer to see it here.</p>'
            : '<p>No threads yet.</p><p class="threads-empty-hint">Use the New thread button to start one.</p>';
        el.innerHTML = `<div class="empty-state">${empty}</div>`;
        return;
    }
    // Only a bounded window of rows is mounted. The row markup is the old
    // full-render template verbatim (same statically imported escapers), so the
    // XSS guards are unchanged; only the number of mounted nodes is capped.
    window.BoundedList.render(el, threads, {
        getKey: (t, index) => `thread:${index}:${String(t?.id ?? '')}`,
        createItem: (t) => {
            const state = t.state || (t.locked?'locked':'active');
            // `message_count` is server-controlled. Interpolating it raw let a
            // string such as `<img src=x onerror=...>` become live markup in the
            // innerHTML template below. Coerce to a finite, non-negative integer
            // so only digits can ever reach the sink: `Number('Infinity')` is
            // truthy, so the old `|| 0` still printed "Infinity msgs", and a
            // fractional count printed "1.5 msgs".
            const rawCount = Number(t.message_count);
            const count = Number.isFinite(rawCount) ? Math.max(0, Math.floor(rawCount)) : 0;
            const template = document.createElement('template');
            template.innerHTML = `<div class="thread-row" data-thread-id="${escapeAttribute(String(t.id))}" role="button" aria-label="Open thread ${escapeAttribute(t.name || "Untitled")}">
            <div class="thread-row-main">
                <span class="thread-name">${escapeHtml(t.name||'Untitled')}</span>
                <span class="thread-meta">${escapeHtml(state)} · ${count} msgs</span>
            </div>
            <span class="thread-chevron"><i class="ph ph-caret-right"></i></span>
        </div>`;
            const row = template.content.firstElementChild;
            // Render path: derive the row stop from the active thread flag.
            row.tabIndex = threadItemTabIndex(String(t.id) === String(_activeThreadId));
            return row;
        },
    });
    // Window swaps keep keyed nodes, so a newly mounted row has no derived
    // stop; an off-screen active thread must still leave one visible stop.
    setThreadListTabStops(
        [...el.querySelectorAll('.thread-row[data-thread-id]')],
        _activeThreadId,
    );
    // Delegate open from the stable container: O(1) listeners instead of two
    // per thread, and they keep working across window swaps because they are
    // bound to the container, not to individual rows.
    if (!el.dataset.threadHandlerBound) {
        el.dataset.threadHandlerBound = '1';
        el.addEventListener('click', (e) => {
            const row = e.target.closest?.('.thread-row[data-thread-id]');
            if (row) openThread(row.dataset.threadId);
        });
        el.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const row = e.target.closest?.('.thread-row[data-thread-id]');
            if (!row) return;
            e.preventDefault();
            openThread(row.dataset.threadId);
        });
    }
}

export async function showCreateThreadModal(parentMessageId=null) {
    const channelId = AppState.currentChannel?.id;
    if (!channelId) { window.showToast('Select a channel first','error'); return; }
    let modal = document.getElementById('create-thread-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id='create-thread-modal'; modal.className='modal hidden';
        modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="create-thread-modal-title"><div class="modal-header modal-header-has-close"><h2 id="create-thread-modal-title">New Thread</h2><button class="close-btn" data-close aria-label="Close">&times;</button></div><div class="modal-body"><div class="form-group"><label for="thread-name-input">Thread name</label><input id="thread-name-input" class="form-input" maxlength="100" placeholder="Discussion topic"><small id="thread-name-error" class="field-error" role="alert" aria-live="assertive"></small></div><div class="form-group"><label for="thread-type-select">Type</label><select id="thread-type-select" class="form-input"><option value="public">Public (everyone in channel)</option><option value="private">Private (invite only)</option></select></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button id="thread-create-confirm" class="btn btn-primary">Create</button></div></div>`;
        document.body.appendChild(modal);

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and the Tab trap.
        // Keep one close alias on the cached element so the x / Cancel / overlay
        // and a successful create all take the same close path.
        const close = () => closeModal('create-thread-modal');
        modal._close = close;

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });

        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click', close));
    }
    modal.querySelector('#thread-name-input').value = '';
    clearFieldError('thread-name-input', 'thread-name-error');
    openModal('create-thread-modal');
    // openModal focuses the first focusable control (the X button). The name
    // input is this dialog's primary control, so focus it explicitly.
    modal.querySelector('#thread-name-input').focus();
    // Detach any listener left on the cached modal's button by a previous
    // open, then keep the LIVE button in `confirm`. The busy state, the
    // duplicate guard and the listener must all target the element the user
    // can actually click -- not a detached node replaced below.
    const staleConfirm = modal.querySelector('#thread-create-confirm');
    const confirm = staleConfirm.cloneNode(true);
    staleConfirm.parentNode.replaceChild(confirm, staleConfirm);
    const handler = async () => {
        // A second click (or repeat activation) while the first create is in
        // flight must not start a second request. The disabled flag is the
        // guard because a host/stub can still dispatch a click on the button.
        if (confirm.disabled) return;
        const name = modal.querySelector('#thread-name-input').value.trim();
        if (!name) {
            flagFieldError('thread-name-input', 'thread-name-error', 'Name required');
            window.showToast('Name required', 'error');
            return;
        }
        const type = modal.querySelector('#thread-type-select').value;
        confirm.disabled=true; confirm.textContent='Creating…';
        // UX-142: a disabled button with a busy label is silent to assistive
        // tech. Mirror the sibling Join/Leave and reply-send handlers: mark
        // the live button and the create dialog busy for the whole round trip.
        confirm.setAttribute('aria-busy', 'true');
        modal?.setAttribute?.('aria-busy', 'true');
        try {
            const res = await PlexiAPI.createThread(channelId, { name, thread_type:type, parent_message_id: parentMessageId });
            if (res.error) throw new Error(res.error.message);
            modal._close();
            window.showToast('Thread created','success');
            await fetchThreadsForChannel(channelId);
            renderThreadsList(getCachedThreads(channelId));
            if (res.id) openThread(res.id);
        } catch(e){ window.showToast('Failed: '+e.message,'error'); }
        finally {
            confirm.disabled=false; confirm.textContent='Create';
            // Settle both flags on every completion path, including the
            // resolved-error and thrown-error paths as well as success.
            confirm.removeAttribute('aria-busy');
            modal?.removeAttribute?.('aria-busy');
        }
    };
    confirm.addEventListener('click', handler);
}

export async function openThread(threadId) {
    syncThreadCacheOwner();
    _activeThreadId = String(threadId);
    // Selection path: move the single Tab stop to the newly active thread.
    const threadListEl = document.getElementById('threads-list');
    if (threadListEl) {
        setThreadListTabStops(
            [...threadListEl.querySelectorAll('.thread-row[data-thread-id]')],
            _activeThreadId,
        );
    }
    // Capture the opener before we build/focus the drawer so closing it can put
    // the user back where they were instead of on a hidden control.
    const previousFocus = document.activeElement;
    let drawer = document.getElementById('thread-drawer');
    if (!drawer) {
        drawer = document.createElement('aside');
        drawer.id='thread-drawer'; drawer.className='thread-drawer';
        drawer.setAttribute('aria-label', 'Thread detail');
        drawer.innerHTML = `
            <div class="thread-drawer-header">
                <button class="icon-btn" id="thread-back-btn" aria-label="Back to threads"><i class="ph ph-arrow-left"></i></button>
                <h3 id="thread-title">Thread</h3>
                <button class="icon-btn" id="thread-close-btn" aria-label="Close thread"><i class="ph ph-x"></i></button>
            </div>
            <div id="thread-messages" class="thread-messages" aria-live="polite"></div>
            <form id="thread-form" class="thread-form"><input id="thread-input" class="form-input" placeholder="Reply in thread…" aria-label="Reply in thread" autocomplete="off"><button type="submit" class="btn btn-primary">Send</button></form>
            <div class="thread-actions-bar">
                <button id="thread-join-btn" class="btn btn-secondary btn-sm" aria-pressed="false">Join</button>
                <button id="thread-leave-btn" class="btn btn-secondary btn-sm" aria-pressed="false" hidden disabled>Leave</button>
                <button id="thread-archive-btn" class="btn btn-secondary btn-sm">Archive</button>
                <button id="thread-lock-btn" class="btn btn-secondary btn-sm">Lock</button>
                <button id="thread-delete-btn" class="btn btn-danger btn-sm">Delete</button>
            </div>
        `;
        document.querySelector('.app-container')?.appendChild(drawer);
        drawer.querySelector('#thread-close-btn').addEventListener('click', ()=>closeThreadDrawer(drawer));
        drawer.querySelector('#thread-back-btn').addEventListener('click', ()=>closeThreadDrawer(drawer));
        // The drawer is an <aside>, so the shared modal Escape handler
        // never sees it. Escape while focus is in the reply composer must
        // dismiss the panel and hand focus back to the originating message;
        // otherwise keyboard users are trapped in the overlay and hiding
        // the focused composer drops focus to <body>. Bound to the drawer
        // so it only fires while focus is inside THIS panel: a stacked
        // dialog keeps focus (and Escape) for itself.
        drawer.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !drawer.classList.contains('open')) return;
            e.preventDefault();
            closeThreadDrawer(drawer);
        });
        drawer.querySelector('#thread-form').addEventListener('submit', async (e)=>{
            e.preventDefault();
            const form = drawer.querySelector('#thread-form');
            const inp = drawer.querySelector('#thread-input');
            const sendBtn = form.querySelector('button[type="submit"]');
            // A disabled button does not stop a form submit triggered by Enter
            // in the input, so use it as the in-flight guard too: a second
            // submit while a reply is pending would post the draft twice.
            if (sendBtn && sendBtn.disabled) return;
            const text = inp.value.trim(); if (!text) return;
            // In-panel feedback for the whole round trip: disable Send and
            // show a sending label, then restore the original label in the
            // finally below on both success and failure.
            const previousLabel = sendBtn ? sendBtn.textContent : null;
            if (sendBtn) {
                sendBtn.disabled = true;
                sendBtn.textContent = 'Sending…';
                // Match the Join/Leave follow-toggle handlers above: mark the
                // in-flight control and the thread panel busy for the whole
                // round trip so assistive tech never sees a stale Send button.
                sendBtn.setAttribute('aria-busy', 'true');
                drawer.setAttribute('aria-busy', 'true');
            }
            inp.value='';
            try {
                const res = await PlexiAPI.sendThreadMessage(_activeThreadId, text);
                // PlexiAPI resolves with {error} rather than throwing, so the
                // catch below never saw a refused send. Answer it here and put
                // the text back so the message is not lost.
                if (res && res.error) {
                    window.showToast('Send failed: ' + res.error.message, 'error');
                    inp.value = text;
                    if (sendBtn) sendBtn.removeAttribute('aria-busy');
                    drawer.removeAttribute('aria-busy');
                    return;
                }
                await refreshThreadMessages();
            } catch(err){
                window.showToast('Send failed: '+err.message,'error');
                inp.value = text;
                if (sendBtn) sendBtn.removeAttribute('aria-busy');
                drawer.removeAttribute('aria-busy');
            }
            finally {
                if (sendBtn) {
                    sendBtn.disabled = false;
                    sendBtn.textContent = previousLabel;
                    sendBtn.removeAttribute('aria-busy');
                }
                drawer.removeAttribute('aria-busy');
                // A reply is sent from the composer; after a click on Send the
                // focus sat on the button and the user had to click back into
                // the now-empty field to write another reply. On both success
                // and failure, hand focus back to the composer.
                if (drawer.classList.contains('open')) focusThreadComposer(drawer);
            }
        });
        drawer.querySelector('#thread-join-btn').addEventListener('click', async ()=>{
            const busy = followToggleBegin(drawer);
            if (!busy) return;
            let ok = false;
            try {
                ok = await runThreadAction(PlexiAPI.joinThread(_activeThreadId), 'Joined');
            } finally {
                followToggleEnd(drawer, busy, ok, true);
            }
        });
        drawer.querySelector('#thread-leave-btn').addEventListener('click', async ()=>{
            const busy = followToggleBegin(drawer);
            if (!busy) return;
            let ok = false;
            try {
                ok = await runThreadAction(PlexiAPI.leaveThread(_activeThreadId), 'Left', 'info');
            } finally {
                // Keep the drawer open on a successful Leave: Join becomes the
                // visible control and receives focus, just like the Join path.
                followToggleEnd(drawer, busy, ok, false);
            }
        });
        drawer.querySelector('#thread-archive-btn').addEventListener('click', async ()=>{ if (!await runThreadAction(PlexiAPI.archiveThread(_activeThreadId), 'Archived')) return; await fetchThreadsForChannel(AppState.currentChannel?.id); renderThreadsList(getCachedThreads(AppState.currentChannel?.id)); });
        drawer.querySelector('#thread-lock-btn').addEventListener('click', async ()=>{ await runThreadAction(PlexiAPI.lockThread(_activeThreadId), 'Locked'); });
        drawer.querySelector('#thread-delete-btn').addEventListener('click', async ()=>{
            if (!confirm('Delete this thread?')) return;
            if (!await runThreadAction(PlexiAPI.deleteThread(_activeThreadId), 'Deleted')) return;
            closeThreadDrawer(drawer);
            await fetchThreadsForChannel(AppState.currentChannel?.id); renderThreadsList(getCachedThreads(AppState.currentChannel?.id));
        });
    }
    const wasOpen = drawer.classList.contains('open');
    drawer.classList.add('open');
    registerHistoryDismiss('thread-drawer', () => closeThreadDrawer(drawer));
    if (!wasOpen && !drawer.contains(previousFocus)) {
        _threadDrawerOpener = rememberOpener(previousFocus);
    }
    // Start from the safe "not joined" state until the detail payload says
    // otherwise (a reused drawer would otherwise keep the previous thread's
    // membership state).
    setThreadMembership(drawer, false);
    // The drawer is an overlay: land the user in the reply composer so they can
    // type straight away, instead of leaving keyboard focus on the row behind
    // the panel. The async detail/message loads replace only the messages
    // container, never the form, so focus survives them.
    focusThreadComposer(drawer);
    drawer.querySelector('#thread-title').textContent = 'Thread '+String(threadId).slice(-6);
    // fetch details + messages
    try {
        const t = await PlexiAPI.getThread(threadId);
        if (!t.error) {
            drawer.querySelector('#thread-title').textContent = t.name || t.title || 'Thread';
            // Seed the follow toggle from the detail payload when the server
            // exposes a membership flag; otherwise keep the safe default.
            const member = t.is_member ?? t.joined ?? t.member ?? t.isMember ?? t.following;
            if (typeof member === 'boolean') setThreadMembership(drawer, member);
        }
    } catch {}
    await refreshThreadMessages();
}

async function refreshThreadMessages() {
    if (!_activeThreadId) return;
    const container = document.getElementById('thread-messages');
    if (!container) return;
    // A failed load used to be a dead end: the panel showed the error and
    // the only way to try again was to close the drawer (dropping composer
    // focus and context) and reopen the thread. Both failure branches below
    // now render a Retry control (same btn pattern as the members/friends
    // list error states) that re-runs this refresh in place. The button is
    // replaced by the "Loading…" state synchronously on click, so a second
    // click cannot start a duplicate fetch. Focus follows the outcome: a
    // repeated failure lands on the fresh Retry control instead of <body>,
    // and a success hands focus back to the reply composer.
    const bindThreadRetry = () => {
        container.querySelector?.('.thread-messages-retry')?.addEventListener('click', async () => {
            await refreshThreadMessages();
            const retry = container.querySelector?.('.thread-messages-retry');
            if (retry && typeof retry.focus === 'function') { retry.focus(); return; }
            const drawer = container.closest?.('#thread-drawer') || document.getElementById?.('thread-drawer');
            if (drawer?.classList?.contains?.('open')) focusThreadComposer(drawer);
        });
    };
    container.innerHTML = '<div class="empty-state"><p>Loading…</p></div>';
    try {
        const res = await PlexiAPI.getThreadMessages(_activeThreadId, {limit:50});
        if (res.error) { container.innerHTML = `<div class="empty-state thread-load-error"><p>Failed to load: ${escapeHtml(res.error.message)}</p><button type="button" class="btn btn-secondary thread-messages-retry" aria-label="Retry loading thread messages">Retry</button></div>`; bindThreadRetry(); return; }
        const msgs = Array.isArray(res) ? res : (res.messages||res.results||[]);
        if (msgs.length===0) { container.innerHTML='<div class="empty-state"><p>No messages yet</p></div>'; return; }
        container.innerHTML = msgs.map(m=>{ const time = formatThreadTimestamp(m.created_at||m.timestamp||0); return `<div class="thread-msg"><div class="thread-msg-author">${escapeHtml(m.author_username||m.author_name||'Unknown')}</div><div class="thread-msg-content">${escapeHtml(m.content||'')}</div><div class="thread-msg-time">${time}</div></div>`; }).join('');
        container.scrollTop = container.scrollHeight;
    } catch(e){ container.innerHTML = `<div class="empty-state thread-load-error"><p>Failed to load: ${escapeHtml(e.message)}</p><button type="button" class="btn btn-secondary thread-messages-retry" aria-label="Retry loading thread messages">Retry</button></div>`; bindThreadRetry(); }
}

// context menu hook: add "Create thread" for messages
export function getThreadContextMenuItems(message) {
    if (!AppState.currentChannel) return [];
    return [
        { label: 'Create thread from message', icon: 'chat-teardrop-text', action:'create_thread', handler: ()=> showCreateThreadModal(message.id) },
        { label: 'View threads', icon: 'list', action:'view_threads', handler: ()=> showThreadsPane() },
    ];
}