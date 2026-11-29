// Regression: createErrorState() kept the retry callback closed over the
// *original* error while update(nextError) replaced the preserved context,
// the visible message and the details disclosure. A reused error state thus
// handed stale context to onRetry (e.g. retrying the wrong request after a
// second failure). The handler now reads the current error at click time.
// Scalar / attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const SRC = readFileSync(new URL('../../src/js/ui/error-state.js', import.meta.url), 'utf8');
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { createErrorState } = await import('../../src/js/ui/error-state.js');

test('retry forwards the error currently held after update()', () => {
    const first = { code: 503, message: 'Unavailable' };
    const next = { code: 500, message: 'Server error' };
    let received = null;
    const state = createErrorState({ error: first, onRetry: (err) => { received = err; } });
    state.update(next);
    assert.equal(state.getError(), next, 'preserved context is the updated error');
    state.retry.click();
    assert.equal(received, next, 'retry must not forward the stale original error');
    assert.equal(received && received.code, 500);
});

test('retry still forwards the original error when there was no update', () => {
    const error = { code: 429, message: 'Slow down' };
    let received = null;
    const state = createErrorState({ error, onRetry: (err) => { received = err; } });
    state.retry.click();
    assert.equal(received, error);
});

test('source binds retry to the mutable context, not the constructor parameter', () => {
    assert.match(SRC, /handleRetry = \(event\) => onRetry\(currentError, event\)/,
        'the retry handler reads the refreshed context at click time');
    assert.doesNotMatch(SRC, /onRetry\(error, event\)/, 'the stale constructor error is not forwarded');
    const decl = SRC.indexOf('let currentError = error;');
    const handler = SRC.indexOf('handleRetry = ');
    assert.ok(decl >= 0 && handler > decl, 'mutable context is declared before the handler');
});
