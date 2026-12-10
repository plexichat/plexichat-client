// Autoplay-policy regression: tones requested while the shared AudioContext is
// still "suspended" must not be scheduled onto its frozen timeline.
//
// A browser keeps an AudioContext suspended until a user gesture allows it to
// start, and `currentTime` does not advance while suspended. `_playTone` used to
// call `osc.start(ctx.currentTime)` anyway, so every notification in a burst
// queued its whole envelope at the same instant; the first gesture that resumed
// the context then fired the entire backlog at once - one loud, clipped blast
// instead of a single cue. Only the newest pending cue is kept now and it is
// scheduled once the context actually runs.
//
// Deterministic call counters only, never wall-clock.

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
let rejectNextResume = false;
const scheduledFrequencies = [];

class MockAudioContext {
    constructor() {
        this.state = 'suspended';
        this.currentTime = 0;
        this.destination = {};
    }
    resume() {
        resumeCalls += 1;
        if (rejectNextResume) {
            rejectNextResume = false;
            return Promise.reject(new Error('autoplay blocked'));
        }
        // Flip state on a later microtask, like a real browser: every
        // synchronous playSound() in the same tick still sees 'suspended'.
        return Promise.resolve().then(() => { this.state = 'running'; });
    }
    createOscillator() {
        return {
            type: '', frequency: { value: 0 },
            connect(node) { return node; },
            start() { scheduledFrequencies.push(this.frequency.value); },
            stop() {},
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
    manager._pendingTone = null;
    resumeCalls = 0;
    rejectNextResume = false;
    scheduledFrequencies.length = 0;
}

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('a suspended burst schedules nothing until the context runs', async () => {
    reset();
    const BURST = 25;
    for (let i = 0; i < BURST; i += 1) manager.playSound('message');

    assert.equal(resumeCalls, 1, 'the burst coalesces into one resume()');
    assert.equal(scheduledFrequencies.length, 0,
        'no tone is queued on the frozen timeline while suspended');

    await flush();
    assert.equal(manager._audioCtx.state, 'running', 'the context resumed');
    assert.equal(scheduledFrequencies.length, 1,
        `the burst plays one cue after resume, not ${BURST} stacked tones`);
    assert.equal(scheduledFrequencies[0], 440, 'the message cue is the one kept');
});

test('the newest cue wins when a burst mixes message and mention', async () => {
    reset();
    manager.playSound('message');
    manager.playSound('message');
    manager.playSound('mention');

    await flush();
    assert.equal(scheduledFrequencies.length, 1, 'only one pending cue survives');
    assert.equal(scheduledFrequencies[0], 880, 'the newest (mention) cue is kept');
});

test('a running context schedules immediately and never resumes again', async () => {
    reset();
    manager.playSound('message');
    await flush();
    assert.equal(scheduledFrequencies.length, 1);

    manager.playSound('mention');
    assert.equal(scheduledFrequencies.length, 2, 'running context plays at once');
    assert.equal(scheduledFrequencies[1], 880);
    assert.equal(resumeCalls, 1, 'a running context needs no further resume()');
});

test('a rejected resume drops the cue and a later tone retries', async () => {
    reset();
    rejectNextResume = true;
    manager.playSound('message');
    await flush();

    assert.equal(scheduledFrequencies.length, 0, 'the blocked cue is not stacked');
    assert.equal(manager._resumePromise, null, 'the failed resume is released');

    manager.playSound('mention');
    await flush();
    assert.equal(resumeCalls, 2, 'the next tone retries resume()');
    assert.equal(scheduledFrequencies.length, 1);
    assert.equal(scheduledFrequencies[0], 880, 'the retried cue plays');
});

test('muting sounds while a cue is pending drops it', async () => {
    reset();
    manager.playSound('message');
    manager.soundEnabled = false;

    await flush();
    assert.equal(scheduledFrequencies.length, 0,
        'a cue queued before the mute must not play once the context resumes');
    manager.soundEnabled = true;
});
