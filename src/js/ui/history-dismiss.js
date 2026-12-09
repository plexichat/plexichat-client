/**
 * Browser / Android Back as a dismissal path for overlays.
 *
 * Drawers and sheets are dismissed by Escape, a backdrop tap or a swipe, but
 * the back gesture used to navigate the app underneath the open panel. The
 * fix is the usual history-entry guard: opening an overlay pushes one marker
 * entry, Back pops that entry and runs the registered dismiss callbacks, and
 * closing the overlay through the UI pops the marker again so history does
 * not grow by one dead entry per open.
 *
 * The marker copies the current entry state (so URL, server/channel routing
 * state and settings hashes survive) and adds a private key. Every pop that
 * lands ON a marker is skipped with another back(): this happens when the app
 * pushed a navigation entry while an overlay was open, and undoing that
 * navigation would be worse than one transparent extra history step. The
 * caller (the shell popstate handler) must ask handlePop() before replaying
 * server/channel state, otherwise the marker's copied state would navigate.
 *
 * A factory is exported so the state machine can be unit-tested against a
 * fake history; the app uses the shared instance at the bottom.
 */

const MARKER_KEY = '__pcxHistoryDismiss';

function defaultGetHistory() {
    return typeof window !== 'undefined' ? window.history : null;
}

/**
 * @param {object} [options]
 * @param {() => History|null} [options.getHistory] - history provider (injectable for tests).
 * @returns {{register: Function, unregister: Function, has: Function, handlePop: Function}}
 */
export function createHistoryDismiss({ getHistory = defaultGetHistory } = {}) {
    // key -> dismiss callback. Several overlays can be open at once (a sheet
    // opened over a sidebar, a thread drawer over the mobile nav); one marker
    // backs the whole family and Back dismisses all of them, matching what
    // Escape already does.
    const overlays = new Map();
    // A single popstate event can be seen by more than one listener (the
    // mobile handler and the shell handler). Remember which events were
    // already consumed so listener registration order cannot make the second
    // listener replay the navigation the first one just suppressed.
    const handledEvents = new WeakSet();
    let markerToken = 0;
    let markerActive = false;
    // We called back() ourselves (UI close, or skipping a stale marker) and
    // expect the next pop to be ours, not a user navigation.
    let skipPending = false;
    // An overlay reopened while a back() was pending: push a fresh marker
    // once the pending pop settles.
    let reopenRequested = false;

    function pushMarker() {
        const history = getHistory();
        if (!history || typeof history.pushState !== 'function') return;
        const current = history.state;
        const base = current && typeof current === 'object' ? current : {};
        markerToken += 1;
        try {
            history.pushState({ ...base, [MARKER_KEY]: markerToken }, '');
        } catch {
            // Some embedded/file contexts refuse pushState. The overlay still
            // opens; Back simply keeps its old navigation behaviour.
            return;
        }
        markerActive = true;
    }

    function popMarker() {
        const history = getHistory();
        markerActive = false;
        if (!history || typeof history.back !== 'function') return;
        skipPending = true;
        history.back();
    }

    function sync() {
        if (overlays.size > 0) {
            if (skipPending) {
                reopenRequested = true;
                return;
            }
            if (!markerActive) pushMarker();
            return;
        }

        reopenRequested = false;
        if (!markerActive || skipPending) return;

        const history = getHistory();
        const current = history?.state;
        // The app pushed a navigation entry above the marker. Leave the marker
        // alone: popping now would undo that navigation. The next user Back
        // lands on the marker and is skipped instead.
        if (!current || typeof current !== 'object' || current[MARKER_KEY] !== markerToken) {
            markerActive = false;
            return;
        }
        popMarker();
    }

    function dismissAll() {
        // Clear first: a dismiss callback that runs a normal close path calls
        // unregister(), which must not start another history step.
        const pending = [...overlays.values()].reverse();
        overlays.clear();
        for (const dismiss of pending) {
            try {
                dismiss();
            } catch {
                // One broken overlay must not strand the others in front of
                // an entry the user already navigated away from.
            }
        }
    }

    function processPop(state) {
        const onMarker = Boolean(
            state && typeof state === 'object' && state[MARKER_KEY] != null,
        );

        if (onMarker) {
            // Landed on a marker instead of the entry it guarded. Skip it so
            // the Back press still reaches the previous page entry.
            markerActive = false;
            skipPending = true;
            if (overlays.size > 0) dismissAll();
            getHistory()?.back?.();
            return true;
        }

        if (skipPending) {
            skipPending = false;
            const reopen = reopenRequested && overlays.size > 0;
            reopenRequested = false;
            if (reopen) pushMarker();
            return true;
        }

        if (markerActive) {
            // Back popped our marker: this is the dismissal path.
            markerActive = false;
            if (overlays.size > 0) dismissAll();
            return true;
        }

        return false;
    }

    return {
        /**
         * Back a dismissible overlay with a history entry.
         * @param {string} key - overlay identity.
         * @param {() => void} dismiss - closes the overlay.
         */
        register(key, dismiss) {
            if (typeof dismiss !== 'function') return;
            overlays.set(key, dismiss);
            sync();
        },

        /**
         * The overlay closed through the UI: drop its history guard.
         * @param {string} key - overlay identity.
         */
        unregister(key) {
            if (!overlays.delete(key)) return;
            sync();
        },

        /** @param {string} [key] */
        has(key) {
            return key === undefined ? overlays.size > 0 : overlays.has(key);
        },

        /**
         * Consume a popstate event.
         * @param {PopStateEvent|{state: unknown}} [event]
         * @returns {boolean} true when Back belonged to an overlay.
         */
        handlePop(event) {
            if (event && handledEvents.has(event)) return true;
            const state = event ? event.state : getHistory()?.state;
            const handled = processPop(state);
            if (handled && event) handledEvents.add(event);
            return handled;
        },
    };
}

const shared = createHistoryDismiss();

// Classic (non-module) scripts cannot import this guard, yet some overlays
// are still owned by them -- the settings mobile drawer in the shipped
// public/js/settings-page.js is one. Publish the shared instance on window
// so those scripts can register their dismissal when the bridge is present
// (modules execute before DOMContentLoaded, when the classic drawer binds)
// and silently skip Back handling when it is not.
if (typeof window !== 'undefined' && window) {
    window.__pcxHistoryDismiss = {
        register: (key, dismiss) => shared.register(key, dismiss),
        unregister: (key) => shared.unregister(key),
        handlePop: (event) => shared.handlePop(event),
        has: (key) => shared.has(key),
    };
}

export function registerHistoryDismiss(key, dismiss) {
    shared.register(key, dismiss);
}

export function unregisterHistoryDismiss(key) {
    shared.unregister(key);
}

/**
 * Popstate guard for app navigation handlers: returns true when the Back
 * press dismissed an overlay (or cleaned up its marker) and the app must not
 * replay the history entry's server/channel state.
 * @param {PopStateEvent} event
 */
export function handleHistoryPop(event) {
    return shared.handlePop(event);
}
