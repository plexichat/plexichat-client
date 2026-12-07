// Regression: the "N new messages" pill on the scroll-to-bottom affordance was
// visual-only. Its parent button carries a static aria-label ("Scroll to
// bottom") that masks its subtree, and the pill had no role or accessible name
// of its own, so screen-reader users never learned how many messages arrived
// while they were scrolled up. All assertions are scalar/attribute checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.requestAnimationFrame = (cb) => 1;

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = window.MessageScroller;
assert.ok(Scroller, 'MessageScroller installed');

const container = document.createElement('div');
container.className = 'messages-container';
const list = document.createElement('div');
list.id = 'messages-list';
container.appendChild(list);
document.body.appendChild(container);

Scroller.ensureScrollAffordances(list, container);
const bottom = document.getElementById('scroll-to-bottom-btn');
const countEl = bottom.querySelector('.new-messages-count');

test('count pill exposes a live status role so changes are announced', () => {
    assert.equal(countEl.getAttribute('role'), 'status', 'count is a status region');
    assert.equal(countEl.getAttribute('aria-live'), 'polite', 'count announces politely');
    assert.equal(countEl.getAttribute('aria-atomic'), 'true', 'full count announced atomically');
});

test('no stale spoken count before any messages arrive', () => {
    assert.equal(countEl.hasAttribute('aria-label'), false, 'pill has no count name yet');
    assert.equal(bottom.getAttribute('aria-label'), 'Scroll to bottom', 'base button name intact');
});

test('increment syncs an exact spoken count on pill and focusable button', async () => {
    bottom.classList.remove('hidden');
    const state = { unreadBelowCount: 0 };
    globalThis.AppState = state;
    window.AppState = state;

    await import('../../src/js/modules/messages/message-state.js');
    const MessageState = window.MessageState;

    MessageState.incrementUnreadBelow();
    assert.equal(state.unreadBelowCount, 1, 'counter incremented');
    assert.equal(countEl.textContent, '1', 'visual count updated');
    assert.equal(countEl.getAttribute('aria-label'), '1 new message below', 'pill names singular count');
    assert.equal(
        bottom.getAttribute('aria-label'),
        'Scroll to bottom, 1 new message below',
        'button name carries the count',
    );

    MessageState.incrementUnreadBelow();
    MessageState.incrementUnreadBelow();
    assert.equal(state.unreadBelowCount, 3, 'counter at three');
    assert.equal(countEl.textContent, '3', 'visual count at three');
    assert.equal(countEl.getAttribute('aria-label'), '3 new messages below', 'plural spoken label');
    assert.equal(
        bottom.getAttribute('aria-label'),
        'Scroll to bottom, 3 new messages below',
        'button name tracks the plural count',
    );
});

test('99+ visual cap still speaks the exact count', () => {
    const state = { unreadBelowCount: 99 };
    globalThis.AppState = state;
    window.AppState = state;
    const MessageState = window.MessageState;
    MessageState.incrementUnreadBelow();
    assert.equal(state.unreadBelowCount, 100, 'counter at one hundred');
    assert.equal(countEl.textContent, '99+', 'visual label capped');
    assert.equal(countEl.getAttribute('aria-label'), '100 new messages below', 'exact count still spoken');
});
