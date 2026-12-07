/**
 * Usability regression: the typing indicator is a single DOM element shared by
 * every channel. MessageState.clearTypingStateForChannel() (called by
 * selectChannel() on every channel switch) deleted the previous channel's
 * typing map but never asked the UI to refresh. The indicator therefore kept
 * showing the previous channel's typists until somebody in the newly selected
 * channel happened to send a TYPING_START frame — i.e. it showed for the wrong
 * channel. clearAllTypingState() (account/server switch) had the same hole:
 * state was wiped while another account's typing label stayed on screen.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeAttribute;
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

await import('../../src/js/modules/messages/message-ui.js');
await import('../../src/js/modules/messages/message-state.js');
const MessageState = window.MessageState;

// messages.js wires the UI refresh through this global bridge.
window.updateTypingIndicator = () => window.MessageUI.updateTypingIndicator();

const state = {
    currentUser: { id: 'me' },
    currentChannel: { id: 'chan-a' },
    messages: {},
    unreadCounts: {},
    typingUsers: {},
    dmChannels: [],
};
globalThis.AppState = state;
window.AppState = state;

function setup() {
    document.body.innerHTML = '<div id="message-input-container"></div>';
    state.currentChannel = { id: 'chan-a' };
    state.typingUsers = {};
}

function showAlice() {
    state.typingUsers['chan-a'] = { u1: { username: 'Alice' } };
    window.updateTypingIndicator();
}

function indicator() {
    return document.querySelector('.typing-indicator');
}

test('leaving a channel clears its typing indicator (no stale label in the next channel)', () => {
    setup();
    showAlice();
    assert.ok(indicator(), 'indicator rendered while Alice types in chan-a');
    assert.equal(indicator().textContent.indexOf('Alice') !== -1, true, 'Alice label present before switch');

    // selectChannel() clears the previous channel's typing state before it
    // flips AppState.currentChannel to the newly selected channel.
    MessageState.clearTypingStateForChannel('chan-a');

    assert.equal(indicator() === null, true, 'stale indicator must be removed when the user leaves the channel');
});

test('clearAllTypingState (account/server switch) also clears the visible indicator', () => {
    setup();
    showAlice();
    assert.ok(indicator(), 'indicator rendered before the switch');

    MessageState.clearAllTypingState();

    assert.equal(indicator() === null, true, 'another account\'s typing label must not survive an account switch');
});
