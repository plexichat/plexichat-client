/**
 * Usability regression: typing indicators are ephemeral, second-grained state.
 * Each remote typist is kept alive by a 7s setTimeout and by TYPING_STOP frames
 * arriving on the gateway. Two ordinary situations break both assumptions:
 *
 *  - the tab is hidden: browsers throttle (or freeze) timers in background
 *    tabs, and the page can be suspended for minutes, so the 7s expiry may not
 *    run at all while nobody is looking;
 *  - the gateway drops: TYPING_STOP frames for a typist who stopped while we
 *    were disconnected are never delivered (typing is not replayed on RESUME).
 *
 * In both cases the previous "Alice is typing" label survived the suspension
 * and was repainted when the user came back, showing typing that had long
 * stopped. Typing state must be dropped at those boundaries (hide, show and
 * socket close); fresh TYPING_START frames repopulate it within seconds.
 *
 * The real MessageState/MessageUI are loaded so the assertions check the
 * visible indicator and the state map, not a spy.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = {
    ws: null,
    wsReconnectAttempts: 0,
    currentUser: { id: 'me' },
    currentChannel: { id: 'chan-a' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
};
window.AppState = globalThis.AppState;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

class FakeSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;

    constructor() {
        this.readyState = FakeSocket.CONNECTING;
        this.sent = [];
    }
    send(payload) {
        this.sent.push(payload);
    }
    close() {
        this.readyState = FakeSocket.CLOSED;
    }
}
globalThis.WebSocket = FakeSocket;
window.WebSocket = FakeSocket;

await import('../../src/js/websocket.js');
await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');

const WSM = window.WebSocketManager;
const MessageUI = window.MessageUI;
window.updateTypingIndicator = () => MessageUI.updateTypingIndicator();

WSM.setupVisibilityHandler();

function setHidden(hidden) {
    Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
}

function fireVisibility() {
    document.dispatchEvent(new window.Event('visibilitychange'));
}

function indicator() {
    return document.querySelector('.typing-indicator');
}

function reset() {
    setHidden(false);
    AppState.ws = null;
    AppState.typingUsers = {};
    AppState.currentChannel = { id: 'chan-a' };
    document.body.innerHTML = '<div id="message-input-container"></div>';
    WSM.isTabHidden = false;
    WSM.wasConnectedBeforeHide = false;
    WSM.reconnectPendingBeforeHide = false;
    WSM.reconnectTimeout = null;
    WSM._intentionalDisconnect = false;
    WSM.heartbeatInterval = null;
    MessageUI.updateTypingIndicator();
}

function showAliceTyping() {
    AppState.typingUsers['chan-a'] = { u1: { username: 'Alice' } };
    MessageUI.updateTypingIndicator();
    assert.equal(indicator() !== null, true, 'precondition: Alice is shown as typing');
}

test('hiding the tab drops typing state instead of leaving throttled timers alive', () => {
    reset();
    showAliceTyping();

    setHidden(true);
    fireVisibility();

    assert.equal(indicator() === null, true, 'the indicator must not survive the tab being hidden');
    assert.equal(Object.keys(AppState.typingUsers).length, 0, 'typing state is dropped too');
});

test('returning to the tab drops typing that accumulated while hidden', () => {
    reset();
    setHidden(true);
    fireVisibility();

    // Frames can keep arriving over the still-open socket while hidden, and
    // their expiry timers are throttled; none of this is trustworthy on return.
    showAliceTyping();

    setHidden(false);
    fireVisibility();

    assert.equal(indicator() === null, true, 'stale typing must be cleared before the tab is visible again');
    assert.equal(Object.keys(AppState.typingUsers).length, 0);
});

test('a gateway close drops typing state that can no longer receive TYPING_STOP', () => {
    reset();
    showAliceTyping();
    // A close while hidden is the worst case: no reconnect timer is queued,
    // so nothing else would ever refresh the stale label either.
    WSM.isTabHidden = true;

    WSM.onClose({ code: 1006, target: null });

    assert.equal(indicator() === null, true, 'the indicator must not outlive the gateway connection');
    assert.equal(Object.keys(AppState.typingUsers).length, 0);
});
