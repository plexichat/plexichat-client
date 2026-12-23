/**
 * History writes and Back/Forward replay for server and channel views.
 *
 * Server and channel selection used to call history.pushState()
 * unconditionally, which broke browser navigation three ways:
 *
 *  - popstate replay called selectServer() with auto-select enabled, so
 *    restoring one entry pushed the server URL and a default channel on top
 *    of it, then pushed the target channel again. Every Back press
 *    manufactured new forward entries and Back never reached the previous
 *    view.
 *  - re-selecting the channel already on screen pushed a duplicate entry.
 *  - booting a deep link pushed the server URL and then the channel URL on
 *    top of the entry the browser already had for that link.
 *
 * recordView() is the single write seam. It never writes while an entry is
 * being restored, never duplicates the view already on screen, and folds a
 * channel auto-selected right after its server entry into that entry with
 * replaceState(). The first write on an entry with no state (a fresh deep
 * link) replaces instead of pushes for the same reason.
 *
 * createHistoryReplay() serializes popstate restorations and coalesces rapid
 * Back/Forward presses to the newest entry: one replay at a time owns the
 * shared view while the browser history itself keeps moving.
 */

let restoreDepth = 0;

/** True while an existing history entry is being restored (Back/Forward). */
export function isRestoringHistory() {
    return restoreDepth > 0;
}

/**
 * Run a history restoration without letting it write new entries.
 * @template T
 * @param {() => Promise<T>|T} run
 * @returns {Promise<T>}
 */
export async function withHistoryRestore(run) {
    restoreDepth += 1;
    try {
        return await run();
    } finally {
        restoreDepth -= 1;
    }
}

function activeHistory() {
    if (typeof globalThis.history === 'object' && globalThis.history) {
        return globalThis.history;
    }
    if (typeof window !== 'undefined' && window.history) return window.history;
    return null;
}

/** Pathname of the current entry ('' when there is no location). */
export function currentPathname() {
    const loc = globalThis.location ??
        (typeof window !== 'undefined' ? window.location : null);
    return typeof loc?.pathname === 'string' ? loc.pathname : '';
}

function currentState(history) {
    const state = history?.state;
    return state && typeof state === 'object' ? state : null;
}

/** State object of the current history entry, or null when it has none. */
export function currentHistoryState() {
    return currentState(activeHistory());
}

function sameEntryState(current, state) {
    if (!current) return false;
    if (String(current.server ?? '') !== String(state.server ?? '')) return false;
    return String(current.channel ?? '') === String(state.channel ?? '');
}

/**
 * Record a server/channel view in history.
 *
 * @param {object} view
 * @param {string|number} [view.server] - server id, or 'home' for the DM view.
 * @param {string|number} [view.channel] - channel id; omitted for server-only.
 * @param {string} view.url - pathname that names the view.
 * @param {boolean} [view.sameView] - the caller already knows this view is the
 *   active one (e.g. the same channel was selected again).
 * @returns {'push'|'replace'|'skip'} what was done to history.
 */
export function recordView({ server, channel, url, sameView = false }) {
    const history = activeHistory();
    if (!history || typeof history.pushState !== 'function') return 'skip';
    // Back/Forward restoration: the entry already names the view. Writing
    // here would add a forward entry and trap the Back button.
    if (restoreDepth > 0) return 'skip';

    const state = channel == null ? { server } : { server, channel };
    const current = currentState(history);
    const canReplace = typeof history.replaceState === 'function';
    const pathMatches = currentPathname() === url;

    if (sameView || pathMatches) {
        // The view is already on screen. Keep the entry's state in sync with
        // it so a later Back can replay the view, but never add an entry.
        if (canReplace && pathMatches && !sameEntryState(current, state)) {
            history.replaceState(state, '', url);
        }
        return 'skip';
    }

    // A channel auto-selected right after its server entry is part of the
    // same navigation: replace the server-only entry so Back returns to the
    // previous real view instead of an intermediate stop.
    if (
        canReplace &&
        current &&
        current.channel == null &&
        String(current.server ?? '') === String(server ?? '')
    ) {
        history.replaceState(state, '', url);
        return 'replace';
    }

    history.pushState(state, '', url);
    return 'push';
}

/**
 * Serialize popstate restorations, coalescing queued ones to the newest
 * entry. selectServer()/selectChannel() are async and share one view, so
 * overlapping replays would race; replaying every intermediate entry after a
 * burst of Back presses would also just reload views the user already left.
 *
 * @param {object} deps
 * @param {(server: string, autoSelectDefault?: boolean) => Promise<unknown>} deps.selectServer
 * @param {(channel: string) => Promise<unknown>} deps.selectChannel
 * @returns {(entry: {server: string, channel?: string|number|null}) => Promise<void>}
 */
export function createHistoryReplay({ selectServer, selectChannel }) {
    let chain = Promise.resolve();
    let pending = null;

    function replay(entry) {
        pending = entry;
        chain = chain
            .then(async () => {
                const next = pending;
                pending = null;
                if (!next) return;
                await withHistoryRestore(async () => {
                    // No auto-select: the entry itself says which channel was
                    // on screen, and auto-selecting a default would rewrite
                    // the view the user is going back or forward to.
                    await selectServer(next.server, false);
                    if (next.channel != null) await selectChannel(next.channel);
                });
            })
            .catch(() => {});
        return chain;
    }

    return replay;
}
