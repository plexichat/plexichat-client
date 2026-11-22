// Regression: the message-list scroll affordances are styled and referenced but
// were never inserted into the DOM. `app.html` renders only #messages-container
// and #messages-list, yet CSS defines .scroll-to-bottom-btn / .new-messages-count
// and .jump-to-last-read-btn, and JS looks all of them up by id/class:
//   - MessageScroller.setupScrollListener toggles .hidden on //scroll-to-bottom-btn
//   - MessageState.incrementUnreadBelow() writes .new-messages-count
//   - the last-read divider ("— New —") is rendered but has no floating control
// Because the elements never exist, the whole affordance is inert: no unread
// pill and no way to jump back to the first unread row. These tests drive
// MessageScroller against a minimal DOM. All assertions are boolean/scalar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = window.MessageScroller;
assert.ok(Scroller, 'MessageScroller installed');

const CHANNEL = 'channel-1';

function mount() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    return { container, list };
}

function setState({ lastRead = {}, currentUser = { id: 'u1' }, channelId = CHANNEL, messageCount = 5 }) {
    const messages = {};
    messages[channelId] = Array.from({ length: messageCount }, (_, i) => ({
        id: `m${i}`,
        channel_id: channelId,
        author_id: 'author',
        content: `msg ${i}`,
        created_at: i,
    }));
    const state = {
        currentUser,
        currentChannel: { id: channelId },
        messages,
        lastRead,
        unreadCounts: {},
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

test('jump target is derived from the live read marker, not cached state', () => {
    const messages = [{ id: 'm0' }, { id: 'm1' }, { id: 'm2' }, { id: 'm3' }];
    const target = Scroller.computeUnreadJumpTarget(
        messages,
        { [CHANNEL]: { messageId: 'm1' } },
        CHANNEL,
    );
    assert.equal(target !== null, true, 'a read marker with unread rows yields a target');
    assert.equal(target.dividerIndex === 2, true, 'divider sits after the read message');
    assert.equal(target.unreadCount === 2, true, 'two unread rows remain');
    assert.equal(
        Scroller.computeUnreadJumpTarget(messages, {}, CHANNEL) === null,
        true,
        'no marker -> no target',
    );
    assert.equal(
        Scroller.computeUnreadJumpTarget(messages, { [CHANNEL]: { messageId: 'm3' } }, CHANNEL) === null,
        true,
        'marker on the newest message -> no target',
    );
});

test('the scroll-to-bottom button (with its count slot) is created in the container', () => {
    const { container, list } = mount();
    setState({ lastRead: {} });
    Scroller.ensureScrollAffordances(list, container);

    const bottom = document.getElementById('scroll-to-bottom-btn');
    assert.equal(bottom !== null, true, 'scroll-to-bottom button exists');
    assert.equal(bottom.parentElement === container, true, 'button lives in the messages container');
    assert.equal(bottom.querySelector('.new-messages-count') !== null, true, 'unread count slot exists');
});

test('jump-to-last-read control appears when unread messages sit above the marker', () => {
    const { container, list } = mount();
    setState({ lastRead: { [CHANNEL]: { messageId: 'm2' } } });
    const divider = document.createElement('div');
    divider.className = 'last-read-divider';
    list.appendChild(divider);

    const shown = Scroller.syncJumpToLastRead(list, container);
    assert.equal(shown === true, true, 'affordance visible with unread rows above');

    const btn = document.getElementById('jump-to-last-read-btn');
    assert.equal(btn !== null, true, 'jump button created in the DOM');
    assert.equal(btn.parentElement === container, true, 'jump button in the messages container');
    assert.equal(btn.classList.contains('hidden'), false, 'jump button not hidden');
    assert.equal(btn.getAttribute('aria-label') !== null, true, 'accessible label present');
});

test('account switch with no read marker hides the button (no cross-account leak)', () => {
    const { container, list } = mount();
    const state = setState({ lastRead: { [CHANNEL]: { messageId: 'm1' } }, currentUser: { id: 'u1' } });
    assert.equal(Scroller.syncJumpToLastRead(list, container) === true, true, 'visible for account A');

    // Same tab, different account: lifecycle.js clears lastRead and swaps user.
    state.currentUser = { id: 'u2' };
    state.lastRead = {};
    assert.equal(Scroller.syncJumpToLastRead(list, container) === false, true, 'hidden for account B');
    const btn = document.getElementById('jump-to-last-read-btn');
    assert.equal(btn.classList.contains('hidden'), true, 'no previous-account indicator leaks');
});

test('clicking the jump control scrolls the container to the first unread divider', () => {
    const { container, list } = mount();
    setState({ lastRead: { [CHANNEL]: { messageId: 'm1' } } });
    const divider = document.createElement('div');
    divider.className = 'last-read-divider';
    Object.defineProperty(divider, 'offsetTop', { configurable: true, get: () => 3000 });
    list.appendChild(divider);
    Object.defineProperty(container, 'clientHeight', { configurable: true, get: () => 600 });

    Scroller.syncJumpToLastRead(list, container);
    const btn = document.getElementById('jump-to-last-read-btn');
    container.scrollTop = 9000;
    btn.click();
    assert.equal(container.scrollTop === 2700, true, 'scrollTop moved just above the divider');
});
