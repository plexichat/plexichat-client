// Regression: the floating message scroll affordances are suppressed visually
// only through `.hidden` (opacity:0 + pointer-events:none in messages.css),
// leaving #scroll-to-bottom-btn and #jump-to-last-read-btn exposed as
// actionable buttons in the accessibility tree. The state paint paths must
// mirror the visual suppression with native disabled + aria-disabled.
// Scalar/attribute assertions only — no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.requestAnimationFrame = (cb) => { cb(); return 0; };
globalThis.PlexiAPI = { acknowledgeMessages: () => Promise.resolve() };
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/modules/messages/message-scroller.js');
const Scroller = window.MessageScroller;
assert.ok(Scroller, 'MessageScroller installed');

const CHANNEL = 'channel-1';

function mount(messageCount = 5) {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    const messages = {};
    messages[CHANNEL] = Array.from({ length: messageCount }, (_, i) => ({ id: `m${i}` }));
    const state = {
        currentUser: { id: 'u1' },
        currentChannel: { id: CHANNEL },
        messages,
        lastRead: {},
        unreadCounts: {},
    };
    globalThis.AppState = state;
    window.AppState = state;
    return { container, list, state };
}

test('hidden affordances are announced disabled when first created', () => {
    const { container, list } = mount();
    Scroller.ensureScrollAffordances(list, container);
    for (const id of ['scroll-to-bottom-btn', 'jump-to-last-read-btn']) {
        const btn = document.getElementById(id);
        assert.equal(btn !== null, true, `${id} exists`);
        assert.equal(btn.classList.contains('hidden'), true, `${id} visually suppressed`);
        assert.equal(btn.disabled, true, `${id} natively disabled while hidden`);
        assert.equal(btn.getAttribute('aria-disabled'), 'true', `${id} announced disabled`);
    }
});

test('jump control re-enables only while unread rows sit above the marker', () => {
    const { container, list, state } = mount();
    state.lastRead = { [CHANNEL]: { messageId: 'm1' } };
    assert.equal(Scroller.syncJumpToLastRead(list, container), true, 'target present');
    const btn = document.getElementById('jump-to-last-read-btn');
    assert.equal(btn.classList.contains('hidden'), false, 'shown when target exists');
    assert.equal(btn.disabled, false, 'enabled when shown');
    assert.equal(btn.getAttribute('aria-disabled'), null, 'no stale aria-disabled when shown');

    state.lastRead = {};
    assert.equal(Scroller.syncJumpToLastRead(list, container), false, 'target gone');
    assert.equal(btn.classList.contains('hidden'), true, 'hidden again');
    assert.equal(btn.disabled, true, 'disabled again');
    assert.equal(btn.getAttribute('aria-disabled'), 'true', 'announced disabled again');
});

test('scroll-to-bottom control mirrors its hidden state on scroll', () => {
    const { container, list } = mount();
    Scroller.setupScrollListener(list, async () => {});
    const btn = document.getElementById('scroll-to-bottom-btn');
    Object.defineProperty(container, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, get: () => 100 });

    container.scrollTop = 300;
    container.dispatchEvent(new window.Event('scroll'));
    assert.equal(btn.classList.contains('hidden'), false, 'shown away from bottom');
    assert.equal(btn.disabled, false, 'enabled away from bottom');
    assert.equal(btn.getAttribute('aria-disabled'), null, 'no stale aria-disabled when shown');

    container.scrollTop = 900;
    container.dispatchEvent(new window.Event('scroll'));
    assert.equal(btn.classList.contains('hidden'), true, 'hidden at bottom');
    assert.equal(btn.disabled, true, 'disabled at bottom');
    assert.equal(btn.getAttribute('aria-disabled'), 'true', 'announced disabled at bottom');
});
