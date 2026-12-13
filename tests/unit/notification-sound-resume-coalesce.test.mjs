// Perf regression: notification sound bursts must not issue one
// AudioContext.resume() per notification.
//
// NotificationManager._playTone() reuses a single AudioContext, but a burst of
// messages arriving while that context is still "suspended" (the normal state
// before a user gesture, per autoplay policy) used to call ctx.resume() for
// every tone: resume() is async, so state does not flip synchronously and each
// synchronous playSound() in the burst saw "suspended" and queued another
// resume promise. With N notifications that is N redundant resume operations
// in one tick (N promises, N state transitions on the audio thread).
//
// The fix caches the single in-flight resume promise on the manager and resets
// it when the context settles or is recreated (context "closed" / account
// switch), so the cache is bounded and never leaks across contexts.
//
// Perf is asserted through deterministic call counters, never wall-clock.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.Notification = class {};
globalThis.AppState = { unreadCounts: {}, currentUser: { id: '1' } };
globalThis.escapeHtml = (v) => String(v ?? '');
globalThis.escapeAttribute = (v) => String(v ?? '');
globalThis.formatTimestamp = () => '';
globalThis.updateTotalUnreadBadge = () => {};
globalThis.showToast = () => {};
globalThis.renderAvatar = () => {};
window.renderAvatar = globalThis.renderAvatar;
window.PLEXICHAT_NOTIFICATIONS_READY = true; // skip the DOMContentLoaded init()

let resumeCalls = 0;
let oscillatorCalls = 0;
let contextsCreated = 0;

class MockAudioContext {
    constructor() {
        contextsCreated += 1;
        this.state = 'suspended';
        this.currentTime = 0;
        this.destination = {};
    }
    resume() {
        resumeCalls += 1;
        // Flip state on a later microtask, like a real browser: every
        // synchronous playSound() in the same tick still sees 'suspended'.
        return Promise.resolve().then(() => { this.state = 'running'; });
    }
    createOscillator() {
        oscillatorCalls += 1;
        return {
            type: '', frequency: { value: 0 },
            connect(node) { return node; },
            start() {}, stop() {},
        };
    }
    createGain() {
        return {
            gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
            connect(node) { return node; },
        };
    }
}
window.AudioContext = MockAudioContext;

await import('../../src/js/notifications.js');
const manager = window.NotificationManager;
manager._initialized = true;
manager.soundEnabled = true;
manager.initSounds();

function reset() {
    manager._audioCtx = null;
    manager._resumePromise = null;
    resumeCalls = 0;
    oscillatorCalls = 0;
    contextsCreated = 0;
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('a burst of suspended-context tones coalesces into one resume()', async () => {
    reset();
    const BURST = 25;
    for (let i = 0; i < BURST; i += 1) manager.playSound('message');

    assert.equal(resumeCalls, 1,
        `25 synchronous tones issued ${resumeCalls} resume() calls; expected 1 coalesced call`);
    assert.equal(oscillatorCalls, 0,
        'no tone is queued on the frozen timeline while the context is suspended');
    assert.equal(contextsCreated, 1, 'a single AudioContext is reused for the whole burst');

    await flush();
    assert.equal(manager._audioCtx.state, 'running', 'the context actually resumed');
    assert.equal(oscillatorCalls, 1,
        'the burst plays one cue after resume instead of stacking all 25 tones');
});

test('a later tone after resume does not call resume() again', async () => {
    reset();
    manager.playSound('message');
    await flush();
    assert.equal(resumeCalls, 1, 'only the first resume was issued');
    assert.equal(manager._resumePromise, null, 'the in-flight promise cache was released');

    manager.playSound('mention');
    assert.equal(resumeCalls, 1, 'a running context needs no further resume()');
    assert.equal(oscillatorCalls, 2, 'the second tone still plays');
});

test('a closed context is rebuilt and may resume again (bounded, no leak)', async () => {
    reset();
    manager.playSound('message');
    await flush();
    assert.equal(resumeCalls, 1);

    // Simulate the context being torn down (e.g. account switch / shutdown).
    manager._audioCtx.state = 'closed';
    manager.playSound('message');
    assert.equal(contextsCreated, 2, 'a closed context is replaced once');
    assert.equal(resumeCalls, 2, 'the fresh suspended context resumes exactly once');
    await flush();
    assert.equal(oscillatorCalls, 2, 'both tones played');
});
