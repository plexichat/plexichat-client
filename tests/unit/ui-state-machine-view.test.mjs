import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const {
    STATE_VIEWS,
    STATE_EVENTS,
    TRANSITIONS,
    canTransition,
    nextState,
    reduceState,
    createStateView,
} = await import('../../src/js/ui/state-machine-view.js');

// The complete expected transition matrix, written independently of the
// implementation so a regression in any cell is caught.
const EXPECTED = {
    idle: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle', RETRY: null },
    loading: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle', RETRY: null },
    content: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle', RETRY: null },
    empty: { LOAD: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle', RETRY: null },
    error: { LOAD: 'loading', RETRY: 'loading', SUCCESS: 'content', EMPTY: 'empty', FAIL: 'error', RESET: 'idle' },
};

test('transition table matches the documented matrix for every state/event pair', () => {
    for (const state of STATE_VIEWS) {
        for (const event of STATE_EVENTS) {
            const expected = EXPECTED[state][event];
            assert.equal(nextState(state, event), expected, `${state} + ${event}`);
            assert.equal(canTransition(state, event), expected !== null, `${state} can ${event}`);
            const reduced = reduceState(state, event);
            assert.equal(reduced.next, expected || state, `${state}/${event} reduced`);
            assert.equal(reduced.changed, expected !== null && expected !== state);
        }
    }
});

test('SUCCESS with isEmpty resolves to empty; invalid events are reported', () => {
    assert.equal(nextState('loading', 'SUCCESS', { isEmpty: true }), 'empty');
    assert.equal(nextState('loading', 'SUCCESS', { isEmpty: false }), 'content');
    assert.equal(nextState('content', 'SUCCESS', { isEmpty: true }), 'empty');
    const invalid = reduceState('content', 'RETRY');
    assert.deepEqual(invalid, { state: 'content', next: 'content', changed: false, reason: 'invalid-transition' });
    assert.equal(nextState('unknown', 'LOAD'), null);
});

test('createStateView renders each state, announces changes and exposes data-state', () => {
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const transitions = [];
    const view = createStateView({ root, doc: window.document, onTransition: (...args) => transitions.push(args) });

    assert.equal(view.getState(), 'idle');
    assert.equal(root.dataset.state, 'idle');
    assert.ok(root.querySelector('.pcx-state-idle'));

    view.send('LOAD', { message: 'Fetching' });
    assert.equal(view.getState(), 'loading');
    assert.equal(root.dataset.state, 'loading');
    assert.ok(root.querySelector('.pcx-skeleton'), 'loading renders a skeleton');
    assert.equal(root.querySelector('[role="status"]').textContent, 'Fetching');

    const content = window.document.createElement('p');
    content.textContent = 'Here are your results';
    view.send('SUCCESS', { content });
    assert.equal(view.getState(), 'content');
    assert.equal(root.querySelector('.pcx-state-stage').textContent.includes('Here are your results'), true);
    assert.ok(view.announcer.textContent.includes('Content loaded'));

    view.send('SUCCESS', { isEmpty: true, message: 'No matches' });
    assert.equal(view.getState(), 'empty');
    assert.equal(root.querySelector('.pcx-state-message').textContent, 'No matches');

    view.send('FAIL', { message: 'Network down' });
    assert.equal(view.getState(), 'error');
    const alert = root.querySelector('[role="alert"]');
    assert.ok(alert);
    assert.ok(alert.textContent.includes('Network down'));

    assert.deepEqual(transitions.map(([next]) => next), ['loading', 'content', 'empty', 'error']);
    view.destroy();
});

test('invalid events are ignored and reported via onInvalid', () => {
    const invalid = [];
    const view = createStateView({
        doc: window.document,
        initialState: 'content',
        onInvalid: (event, state) => invalid.push([event, state]),
    });
    const result = view.send('RETRY');
    assert.equal(result.changed, false);
    assert.equal(view.getState(), 'content');
    assert.deepEqual(invalid, [['RETRY', 'content']]);

    assert.equal(view.send('FAIL').next, 'error');
    assert.equal(view.send('RETRY').next, 'loading');
    view.destroy();
});

test('error state retry button drives the machine back to loading', () => {
    const root = window.document.createElement('div');
    window.document.body.appendChild(root);
    const view = createStateView({ root, doc: window.document });
    view.send('FAIL', { message: 'Oops' });
    const retry = root.querySelector('.pcx-state-retry');
    assert.ok(retry);
    retry.click();
    assert.equal(view.getState(), 'loading');
    assert.equal(root.dataset.state, 'loading');

    view.reset();
    assert.equal(view.getState(), 'idle');
    view.destroy();
});

test('custom renderers override defaults for a state', () => {
    const view = createStateView({
        doc: window.document,
        renderers: {
            content: (payload) => {
                const el = window.document.createElement('div');
                el.className = 'custom-content';
                el.textContent = payload.content;
                return el;
            },
        },
    });
    view.send('SUCCESS', { content: 'custom' });
    assert.equal(view.element.querySelector('.custom-content').textContent, 'custom');
    view.destroy();
});
