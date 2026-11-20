/**
 * Perf regression: typing packets arrive on a timer for every active user, and
 * handleTypingStart calls updateTypingIndicator() for each one. Before, every
 * packet reparsed the indicator's innerHTML even when the visible name list was
 * unchanged. Now the rendered key (channel + ordered names) lives on the
 * element, so identical packets are a no-op while a real change still renders.
 *
 * The key is an escaped JSON array (never a delimiter-joined string), and the
 * element is removed when nobody is typing, so a server-supplied username or a
 * channel switch cannot make one user's label surface for another.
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
const MessageUI = window.MessageUI;

const state = {
    currentChannel: { id: 'chan-a' },
    typingUsers: {},
};
globalThis.AppState = state;

function setup() {
    document.body.innerHTML = '<div id="message-input-container"></div>';
    state.currentChannel = { id: 'chan-a' };
    state.typingUsers = {};
}

function setTyping(channel, entries) {
    state.typingUsers[channel] = entries;
    MessageUI.updateTypingIndicator();
}

function indicator() {
    return document.querySelector('.typing-indicator');
}

test('repeat typing packets for the same users do not reparse the indicator DOM', () => {
    setup();
    setTyping('chan-a', { u1: { username: 'Alice' } });
    const el = indicator();
    assert.ok(el, 'indicator created on first packet');
    const firstChild = el.firstElementChild;
    const firstText = el.textContent;

    for (let i = 0; i < 25; i += 1) setTyping('chan-a', { u1: { username: 'Alice' } });

    assert.equal(indicator(), el, 'same element reused');
    assert.equal(indicator().firstElementChild, firstChild,
        'child nodes must be untouched for identical typing state');
    assert.equal(indicator().textContent, firstText);
    assert.match(firstText, /Alice is typing/);
});

test('a changed name list re-renders and still escapes server names', () => {
    setup();
    setTyping('chan-a', { u1: { username: 'Alice' } });
    const beforeChild = indicator().firstElementChild;

    setTyping('chan-a', {
        u1: { username: 'Alice' },
        u2: { username: '<img src=x onerror=alert(1)>' },
    });
    const after = indicator();
    assert.notEqual(after.firstElementChild, beforeChild, 'new names must re-render');
    assert.match(after.textContent, /Alice and <img src=x onerror=alert\(1\)> are typing/);
    assert.equal(after.querySelector('img'), null, 'username stays escaped, never parsed as markup');

    // A repeat of the new state is again a no-op.
    const child = after.firstElementChild;
    setTyping('chan-a', {
        u1: { username: 'Alice' },
        u2: { username: '<img src=x onerror=alert(1)>' },
    });
    assert.equal(indicator().firstElementChild, child);
});

test('a channel switch re-renders even when the typing names are identical', () => {
    setup();
    setTyping('chan-a', { u1: { username: 'Alice' } });
    const childA = indicator().firstElementChild;

    state.currentChannel = { id: 'chan-b' };
    setTyping('chan-b', { u1: { username: 'Alice' } });
    assert.notEqual(indicator().firstElementChild, childA,
        'channel must be part of the render key');
    assert.match(indicator().textContent, /Alice is typing/);

    // Returning to the first channel must render its own label again rather
    // than reusing the other channel's detached row.
    const childB = indicator().firstElementChild;
    state.currentChannel = { id: 'chan-a' };
    MessageUI.updateTypingIndicator();
    assert.notEqual(indicator().firstElementChild, childB);
    assert.match(indicator().textContent, /Alice is typing/);
});

test('delimiter-like characters in names cannot collide with a two-user list', () => {
    setup();
    setTyping('chan-a', { u1: { username: 'a\u0000b' } });
    const child = indicator().firstElementChild;

    setTyping('chan-a', { u1: { username: 'a' }, u2: { username: 'b' } });
    assert.notEqual(indicator().firstElementChild, child,
        'a single delimiter-containing name must not reuse a two-name label');
    assert.match(indicator().textContent, /a and b are typing/);
});

test('nobody typing removes the indicator; a later packet renders fresh', () => {
    setup();
    setTyping('chan-a', { u1: { username: 'Alice' } });
    assert.ok(indicator());

    state.typingUsers['chan-a'] = {};
    MessageUI.updateTypingIndicator();
    assert.equal(indicator(), null, 'indicator removed when the list empties');

    setTyping('chan-a', { u1: { username: 'Alice' } });
    assert.ok(indicator(), 'indicator recreated with a clean key');
    assert.match(indicator().textContent, /Alice is typing/);
});
