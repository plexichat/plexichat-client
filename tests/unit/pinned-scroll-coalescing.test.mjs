// Regression: the pinned-message list scroll listener must coalesce bursts of
// scroll events into a single layout-reading update per animation frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

// Deterministic rAF stub: capture callbacks instead of painting.
let frames = [];
let nextHandle = 1;
globalThis.requestAnimationFrame = (cb) => {
    const handle = nextHandle++;
    frames.push({ handle, cb });
    return handle;
};
window.requestAnimationFrame = globalThis.requestAnimationFrame;
globalThis.cancelAnimationFrame = () => {};
window.cancelAnimationFrame = globalThis.cancelAnimationFrame;
function flushFrames() {
    const pending = frames;
    frames = [];
    for (const f of pending) f.cb();
    return pending.length;
}

await import('../../src/js/modules/messages/message-actions.js');
const MessageActions = window.MessageActions;

function openPins(count = 200) {
    document.body.innerHTML = '';
    const pins = Array.from({ length: count }, (_, i) => ({
        id: `pin-${i}`,
        author_username: `author-${i}`,
        content: `pinned body ${i}`,
        created_at: Date.now() + i,
    }));
    MessageActions.showPinnedMessagesModal(pins);
    const list = document.getElementById('pinned-messages-list');
    frames = [];
    return list;
}

function spyOnUpdate() {
    let calls = 0;
    const original = MessageActions.updatePinnedWindow;
    MessageActions.updatePinnedWindow = function (...args) {
        calls += 1;
        return original.apply(this, args);
    };
    return {
        get calls() { return calls; },
        restore() { MessageActions.updatePinnedWindow = original; },
    };
}

test('a 25-event scroll burst schedules one frame and runs one update', () => {
    const list = openPins();
    const spy = spyOnUpdate();
    try {
        for (let i = 0; i < 25; i += 1) {
            list.scrollTop = i * 100;
            list.dispatchEvent(new window.Event('scroll'));
        }
        assert.equal(frames.length, 1, 'one rAF for the whole burst');
        assert.equal(spy.calls, 0, 'no layout-reading update inside the burst');
        assert.equal(flushFrames(), 1, 'one frame was pending');
        assert.equal(spy.calls, 1, 'exactly one update after the frame');
    } finally {
        spy.restore();
    }
});

test('a later burst schedules a fresh frame after the first is flushed', () => {
    const list = openPins();
    const spy = spyOnUpdate();
    try {
        list.dispatchEvent(new window.Event('scroll'));
        assert.equal(frames.length, 1);
        flushFrames();
        assert.equal(spy.calls, 1);
        assert.equal(frames.length, 0);

        list.dispatchEvent(new window.Event('scroll'));
        assert.equal(frames.length, 1, 'second burst schedules a new frame');
        assert.equal(spy.calls, 1, 'still one update before flush');
        flushFrames();
        assert.equal(spy.calls, 2, 'second burst produces a second update');
    } finally {
        spy.restore();
    }
});
