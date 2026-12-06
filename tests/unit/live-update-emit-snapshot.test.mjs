import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js touches `window` (LiveUpdate fallback + cross-chunk export)
// at import time, so the happy-dom globals must exist first.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

// emit() must iterate over a snapshot of the listener list: a handler that
// subscribes or unsubscribes during an emit must not change which handlers
// run for the emit already in progress (Node's EventEmitter clones the
// handler array for the same reason). Iterating the live array lets one
// handler silently skip its neighbours via off(), or drag a newly added
// handler into the current emit via on().

test('a handler removed mid-emit still runs for the emit in progress', () => {
    const calls = [];
    const handlerB = () => calls.push('B');
    const handlerA = () => {
        calls.push('A');
        LiveUpdate.off('SNAPSHOT_OFF', handlerB);
    };
    LiveUpdate.on('SNAPSHOT_OFF', handlerA);
    LiveUpdate.on('SNAPSHOT_OFF', handlerB);

    LiveUpdate.emit('SNAPSHOT_OFF', {});

    assert.deepEqual(calls, ['A', 'B']);
});

test('a handler added mid-emit does not run until the next emit', () => {
    const calls = [];
    const late = () => calls.push('late');
    const adder = () => {
        calls.push('adder');
        LiveUpdate.on('SNAPSHOT_ON', late);
    };
    LiveUpdate.on('SNAPSHOT_ON', adder);

    LiveUpdate.emit('SNAPSHOT_ON', {});
    assert.deepEqual(calls, ['adder']);

    LiveUpdate.emit('SNAPSHOT_ON', {});
    assert.deepEqual(calls, ['adder', 'adder', 'late']);
});

test('a handler that unsubscribes itself still lets later handlers run once', () => {
    const calls = [];
    const selfRemoving = () => {
        calls.push('self');
        LiveUpdate.off('SNAPSHOT_SELF', selfRemoving);
    };
    const after = () => calls.push('after');
    LiveUpdate.on('SNAPSHOT_SELF', selfRemoving);
    LiveUpdate.on('SNAPSHOT_SELF', after);

    LiveUpdate.emit('SNAPSHOT_SELF', {});
    assert.deepEqual(calls, ['self', 'after']);

    LiveUpdate.emit('SNAPSHOT_SELF', {});
    assert.deepEqual(calls, ['self', 'after', 'after']);
});
