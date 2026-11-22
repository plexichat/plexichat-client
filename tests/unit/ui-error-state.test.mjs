import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createErrorState } = await import('../../src/js/ui/error-state.js');

test('renders an alert with the error message and optional details', () => {
    const error = new Error('Network timeout');
    error.stack = 'Error: Network timeout\n  at fetch';
    const state = createErrorState({ error, showDetails: true });
    assert.equal(state.getAttribute('role'), 'alert');
    assert.equal(state.querySelector('.pcx-error-state-message').textContent, 'Network timeout');
    const details = state.querySelector('.pcx-error-state-details');
    assert.ok(details);
    assert.match(details.querySelector('pre').textContent, /at fetch/);
});

test('an explicit message overrides the error message', () => {
    const state = createErrorState({ error: new Error('raw'), message: 'Could not save your changes.' });
    assert.equal(state.querySelector('.pcx-error-state-message').textContent, 'Could not save your changes.');
});

test('retry preserves and forwards the original error object', () => {
    const error = { code: 503, message: 'Unavailable' };
    let received;
    let event;
    const state = createErrorState({ error, onRetry: (err, e) => { received = err; event = e; } });
    assert.equal(state.getError(), error);
    state.retry.click();
    assert.equal(received, error, 'the identical error context is forwarded');
    assert.ok(event);
});

test('update replaces the preserved context and visible message', () => {
    const state = createErrorState({ error: new Error('old') });
    const next = new Error('new failure');
    state.update(next);
    assert.equal(state.getError(), next);
    assert.equal(state.querySelector('.pcx-error-state-message').textContent, 'new failure');
});

test('destroy removes the retry listener and the node', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let calls = 0;
    const state = createErrorState({ title: 'Bad', onRetry: () => { calls += 1; } });
    host.appendChild(state);
    state.destroy();
    assert.equal(document.body.contains(state), false);
    state.retry.click();
    assert.equal(calls, 0);
});

test('an empty retry label omits the button', () => {
    const state = createErrorState({ title: 'Fatal', retryLabel: '' });
    assert.equal(state.retry, null);
});
