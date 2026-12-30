// Regression: the shared .messages-container outlives channel switches, so
// setupScrollListener() is called again with the newly opened channel's
// load-older callback on every switch. The install latch
// (`container._scrollListenerSetup`) returned early and kept the FIRST
// channel's closure: scrolling to the top of any later channel paginated the
// channel the listener was originally bound to, merged the older rows into
// that channel's state and repainted it over the conversation on screen.
// The newest callback must win.
//
// happy-dom only because the listener wires real buttons/events; assertions
// are scalar/array equality, no DOM deep-diff.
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
        currentChannel: { id: 'B' },
        messages: { A: [{ id: 'a1' }], B: [{ id: 'b1' }] },
        lastRead: {},
        unreadCounts: {},
    };
    globalThis.AppState = state;
    window.AppState = state;
    return { container, list };
}

test('a channel switch rebinds the load-older callback to the channel on screen', () => {
    const { container, list } = mount();
    const calls = [];
    Scroller.setupScrollListener(list, async () => { calls.push('channel-A'); });
    // Channel switch: same container and list, new channel's callback.
    Scroller.setupScrollListener(list, async () => { calls.push('channel-B'); });

    Object.defineProperty(container, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(container, 'clientHeight', { configurable: true, get: () => 100 });
    container.scrollTop = 0; // near the top: the load-older trigger zone
    container.dispatchEvent(new window.Event('scroll'));

    assert.deepEqual(calls, ['channel-B'], 'pagination belongs to the channel on screen');
});
