import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js is a classic global script: it reads `window`/`document` at
// import time, so install the happy-dom globals first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

// Count Array.prototype.slice calls for the duration of `fn`, restoring the
// original even on a throw. emit() used to clone its listener array with
// `hs.slice()` on every dispatch; a scalar call count is a deterministic proxy
// for how many listener-list copies one dispatch pays.
function countSlices(fn) {
    const original = Array.prototype.slice;
    let calls = 0;
    Array.prototype.slice = function (...args) {
        calls += 1;
        return original.apply(this, args);
    };
    try {
        fn();
    } finally {
        Array.prototype.slice = original;
    }
    return calls;
}

test('emit copies the listener list zero times per dispatch', () => {
    const listeners = 4;
    const dispatches = 1000;
    let runs = 0;
    for (let i = 0; i < listeners; i += 1) {
        LiveUpdate.on('NO_COPY', () => { runs += 1; });
    }

    const slices = countSlices(() => {
        for (let i = 0; i < dispatches; i += 1) LiveUpdate.emit('NO_COPY', i);
    });

    // Before copy-on-write this was one slice() per dispatch (1000 here).
    assert.equal(slices, 0, `emit copied the listener list ${slices} times`);
    assert.equal(runs, listeners * dispatches, 'every listener still ran for every dispatch');
});
