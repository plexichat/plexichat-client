// Regression: the "N new messages" pill is one shared button while its count
// lives in a single global (AppState.unreadBelowCount). Switching channels
// never cleared either, so a channel opened at its saved offset inherited the
// count of the channel the reader just left -- and the first arrival there
// showed "N+1 new messages" for a single message. Scalar/attribute assertions
// only, no DOM deep-diff.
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

const CHANNEL_A = 'channel-a';

function mount() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'messages-container';
    const list = document.createElement('div');
    list.id = 'messages-list';
    container.appendChild(list);
    document.body.appendChild(container);
    const state = {
        currentUser: { id: 'u1' },
        currentChannel: { id: CHANNEL_A },
        messages: { [CHANNEL_A]: [{ id: 'a1' }], 'channel-b': [{ id: 'b1' }] },
        lastRead: {},
        unreadCounts: {},
        unreadBelowCount: 0,
    };
    globalThis.AppState = state;
    window.AppState = state;
    return { container, list, state };
}

test('opening another channel at its saved offset drops the previous unread count', () => {
    const { container, list, state } = mount();
    Scroller.ensureScrollAffordances(list, container);
    const bottom = document.getElementById('scroll-to-bottom-btn');
    const pill = bottom.querySelector('.new-messages-count');

    // The reader left channel A scrolled up with seven rows below.
    state.unreadBelowCount = 7;
    bottom.classList.remove('hidden');
    pill.textContent = '7';
    pill.setAttribute('aria-label', '7 new messages below');
    bottom.setAttribute('aria-label', 'Scroll to bottom, 7 new messages below');

    // Channel B has a saved offset, so the switch restores a number instead of
    // pinning to the bottom.
    Scroller.scrollToBottom(480);

    assert.equal(container.scrollTop, 480, 'saved offset still restored');
    assert.equal(state.unreadBelowCount, 0, 'counter starts clean for the incoming channel');
    assert.equal(pill.textContent, '', 'visual pill cleared');
    assert.equal(pill.hasAttribute('aria-label'), false, 'spoken pill name cleared');
    assert.equal(bottom.getAttribute('aria-label'), 'Scroll to bottom', 'button name reset');
});
