/**
 * Unified empty / error / loading / content state view.
 *
 * A single component owns the state machine and the DOM for all four states,
 * so callers stop hand-rolling "if loading ... else if error ... else" blocks.
 * The transition table is exported as a pure function set and can be tested
 * exhaustively without a DOM; the view layer adds accessible announcements,
 * a retry affordance and a `data-state` hook for styling.
 */

import { createSkeleton } from './skeleton-loader.js';

export const STATE_VIEWS = Object.freeze(['idle', 'loading', 'empty', 'error', 'content']);
export const STATE_EVENTS = Object.freeze(['LOAD', 'SUCCESS', 'FAIL', 'EMPTY', 'RETRY', 'RESET']);

/** Allowed transitions. A missing entry means the event is ignored. */
export const TRANSITIONS = Object.freeze({
    idle: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
    loading: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
    content: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
    empty: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
    error: { LOAD: 'loading', RETRY: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
});

/** Whether `event` is legal from `from`. Pure. */
export function canTransition(from, event) {
    return Boolean(TRANSITIONS[from] && TRANSITIONS[from][event]);
}

/**
 * Resolve the target state for an event. A SUCCESS payload with `isEmpty: true`
 * resolves to `empty` instead of `content`. Returns null for illegal events.
 */
export function nextState(from, event, payload = {}) {
    const target = TRANSITIONS[from] && TRANSITIONS[from][event];
    if (!target) return null;
    if (event === 'SUCCESS' && payload && payload.isEmpty === true) return 'empty';
    return target;
}

/**
 * Pure reducer describing the outcome of an event.
 * @returns {{state: string, next: string, changed: boolean, reason: string}}
 */
export function reduceState(from, event, payload = {}) {
    const next = nextState(from, event, payload);
    if (!next) return { state: from, next: from, changed: false, reason: 'invalid-transition' };
    return { state: from, next, changed: next !== from, reason: 'ok' };
}

function asNode(doc, value) {
    if (value == null) return doc.createTextNode('');
    if (typeof value === 'string' || typeof value === 'number') {
        const span = doc.createElement('span');
        span.textContent = String(value);
        return span;
    }
    return value;
}

function defaultRenderers(doc) {
    return {
        idle: () => {
            const el = doc.createElement('div');
            el.className = 'pcx-state-idle';
            el.textContent = 'Nothing to show yet.';
            return el;
        },
        loading: (payload = {}) => {
            const wrap = doc.createElement('div');
            wrap.className = 'pcx-state-loading';
            wrap.appendChild(createSkeleton({
                shape: payload.shape || 'text',
                lines: payload.lines || 4,
                label: payload.message || 'Loading…',
            }));
            return wrap;
        },
        empty: (payload = {}) => {
            const el = doc.createElement('div');
            el.className = 'pcx-state-empty';
            const icon = doc.createElement('div');
            icon.className = 'pcx-state-icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = payload.icon || '○';
            const message = doc.createElement('p');
            message.className = 'pcx-state-message';
            message.textContent = payload.message || 'Nothing here yet.';
            el.append(icon, message);
            if (payload.action) el.appendChild(asNode(doc, payload.action));
            return el;
        },
        error: (payload = {}, ctx = {}) => {
            const el = doc.createElement('div');
            el.className = 'pcx-state-error';
            el.setAttribute('role', 'alert');
            const icon = doc.createElement('div');
            icon.className = 'pcx-state-icon pcx-state-icon--error';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = '!';
            const message = doc.createElement('p');
            message.className = 'pcx-state-message';
            message.textContent = payload.message || 'Something went wrong.';
            el.append(icon, message);
            if (payload.retry !== false && typeof ctx.send === 'function') {
                const button = doc.createElement('button');
                button.type = 'button';
                button.className = 'btn btn-secondary pcx-state-retry';
                button.textContent = payload.retryLabel || 'Retry';
                button.addEventListener('click', () => ctx.send('RETRY'));
                el.appendChild(button);
            }
            return el;
        },
        content: (payload = {}) => asNode(doc, payload.content),
    };
}

const ANNOUNCEMENTS = {
    idle: 'Ready.',
    loading: 'Loading content.',
    empty: 'No content available.',
    error: 'An error occurred.',
    content: 'Content loaded.',
};

/**
 * Create a unified state view.
 *
 * @param {object} [options]
 * @param {Document} [options.doc]
 * @param {HTMLElement} [options.root] - Existing element; created when omitted.
 * @param {string} [options.initialState='idle']
 * @param {object} [options.renderers] - Override one or more default renderers.
 * @param {Function} [options.onTransition] - (next, previous, event, payload).
 * @param {Function} [options.onInvalid] - (event, current) for rejected events.
 * @returns {object} Controller with send/transition/getState/can/reset/destroy.
 */
export function createStateView(options = {}) {
    const doc = options.doc || document;
    const root = options.root || doc.createElement('div');
    const renderers = { ...defaultRenderers(doc), ...(options.renderers || {}) };
    let state = STATE_VIEWS.includes(options.initialState) ? options.initialState : 'idle';

    root.classList.add('pcx-state-view');
    root.dataset.state = state;

    const stage = doc.createElement('div');
    stage.className = 'pcx-state-stage';

    const announcer = doc.createElement('span');
    announcer.className = 'pcx-sr-only';
    announcer.setAttribute('role', 'status');
    announcer.setAttribute('aria-live', 'polite');
    announcer.setAttribute('aria-atomic', 'true');

    root.append(stage, announcer);

    function render(payload) {
        stage.textContent = '';
        const factory = renderers[state] || renderers.idle;
        const node = asNode(doc, factory(payload || {}, { send, state }));
        stage.appendChild(node);
        root.dataset.state = state;
    }

    function announce(payload) {
        const custom = payload && payload.announcement;
        const message = custom || ANNOUNCEMENTS[state] || '';
        // Legal self-transitions (LOAD while loading, EMPTY while empty,
        // SUCCESS while content, FAIL while error, RESET while idle) repaint
        // the same status. Rewriting identical text into a polite live region
        // makes assistive tech re-announce a stale message on every repaint,
        // so only write when the announcement actually changes.
        if (announcer.textContent !== message) announcer.textContent = message;
    }

    function send(event, payload = {}) {
        const result = reduceState(state, event, payload);
        if (!canTransition(state, event)) {
            if (typeof options.onInvalid === 'function') options.onInvalid(event, state);
            return result;
        }
        const previous = state;
        state = result.next;
        if (typeof options.onTransition === 'function') {
            options.onTransition(state, previous, event, payload);
        }
        render(payload);
        announce(payload);
        return { ...result, state };
    }

    function reset() {
        const previous = state;
        state = 'idle';
        render({});
        announce({});
        if (typeof options.onTransition === 'function') options.onTransition(state, previous, 'RESET', {});
    }

    render({});

    return {
        element: root,
        stage,
        announcer,
        getState: () => state,
        can: (event) => canTransition(state, event),
        send,
        transition: send,
        reset,
        destroy() {
            if (root.parentNode) root.parentNode.removeChild(root);
        },
    };
}
