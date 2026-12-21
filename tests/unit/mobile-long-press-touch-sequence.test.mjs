/**
 * Long-press must track one touch sequence, not raw touchstart events.
 *
 * mobile.js reveals the message action toolbar 400ms after a touchstart on a
 * message. The handler only listened to touchend/touchmove, so:
 *   - a touchcancel (the browser claiming the gesture for a scroll, a system
 *     gesture, or the start of a pinch) left the timer running: the toolbar
 *     appeared and the phone buzzed mid-gesture;
 *   - a second finger (pinch-zoom on message text or media) armed a fresh timer
 *     instead of ending the press, so holding a pinch still revealed actions;
 *   - a second touchstart overwrote the timer handle without clearing it, so
 *     the first message's timer leaked and fired too.
 *
 * These tests drive the real listener through happy-dom with mocked timers.
 * Scalar/attribute assertions only - no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;

await import('../../src/js/mobile.js');
const MobileManager = win.MobileManager;

const DELAY = 400;

/** Fresh message list bound to the long-press listeners. */
function setup() {
    document.body.innerHTML = `
        <div id="messages-list">
            <div class="message" id="m1"></div>
            <div class="message" id="m2"></div>
        </div>`;
    MobileManager.isMobile = true;
    MobileManager._setupLongPress();
    return document.getElementById('messages-list');
}

/** Dispatch a touch event carrying `fingers` touch points. */
function touch(target, type, fingers = 1) {
    const event = new win.Event(type, { bubbles: true, cancelable: true });
    const points = Array.from({ length: fingers }, () => ({ clientX: 10, clientY: 10 }));
    Object.defineProperty(event, 'touches', { value: points });
    Object.defineProperty(event, 'changedTouches', { value: points });
    target.dispatchEvent(event);
}

const pressing = (message) => message.classList.contains('pressing');
const shown = (message) => message.classList.contains('show-actions');

test('a still touch reveals actions after the delay (baseline)', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setup();
    const message = document.getElementById('m1');

    touch(message, 'touchstart');
    assert.equal(pressing(message), true, 'press feedback starts immediately');
    t.mock.timers.tick(DELAY);

    assert.equal(shown(message), true, 'a held touch opens the toolbar');
    assert.equal(pressing(message), false, 'press feedback is cleared once shown');
});

test('a quick tap never reveals actions', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setup();
    const message = document.getElementById('m1');

    touch(message, 'touchstart');
    touch(message, 'touchend');
    t.mock.timers.tick(DELAY);

    assert.equal(shown(message), false, 'lifting the finger before the delay cancels');
});

test('a cancelled touch sequence never reveals actions', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setup();
    const message = document.getElementById('m1');

    touch(message, 'touchstart');
    touch(message, 'touchcancel');

    assert.equal(pressing(message), false, 'cancel clears the press feedback');
    t.mock.timers.tick(DELAY);
    assert.equal(shown(message), false, 'a cancelled touch must not open the toolbar');
});

test('a two-finger (pinch) touch never arms the long-press', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setup();
    const message = document.getElementById('m1');

    touch(message, 'touchstart', 2);
    assert.equal(pressing(message), false, 'multi-touch is not a long-press');

    t.mock.timers.tick(DELAY);
    assert.equal(shown(message), false, 'pinching must not open the toolbar');
});

test('a second finger cancels the first pending press', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    setup();
    const first = document.getElementById('m1');
    const second = document.getElementById('m2');

    touch(first, 'touchstart');
    touch(second, 'touchstart', 2);
    t.mock.timers.tick(DELAY);

    assert.equal(shown(first), false, 'the first message timer must not leak');
    assert.equal(shown(second), false, 'the second finger must not arm a timer');
});
