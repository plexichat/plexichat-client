// Regression: window.setReplyTo() interpolated server-controlled
// `author_username` / `content` into an innerHTML template through the mutable
// `window.escapeHtml` bridge. That global is installed by ui/index.js via a
// plain Object.assign, so any page script (or DOM clobbering) could replace it
// with an identity function and turn the reply indicator into a stored-XSS
// sink. Unlike the other message surfaces, nothing sanitizes this markup
// downstream. The helper is now the statically imported escapeHtml.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = {};

// The bridge IIFE bails out unless these modules are present.
window.MessageState = {};
window.MessageUI = {};
window.MessageScroller = {};

await import('../../src/js/messages.js');
const { setReplyTo } = window;

function setupDom() {
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'message-input-container';
    const input = document.createElement('input');
    input.id = 'message-input';
    container.appendChild(input);
    document.body.appendChild(container);
}

const PAYLOAD = '<img src=x onerror="globalThis.__replyPwned=1">';

test('reply indicator escapes server fields with no window.escapeHtml bridge', () => {
    setupDom();
    delete window.escapeHtml;
    assert.equal(typeof window.escapeHtml, 'undefined', 'bridge must be absent (non-vacuous)');

    assert.doesNotThrow(() => setReplyTo({ id: 'm1', author_username: '<b>alice</b>', content: 'hello' }));

    const indicator = document.querySelector('.reply-indicator');
    assert.ok(indicator, 'indicator rendered without the bridge');
    assert.equal(indicator.querySelector('b'), null, 'markup in the username is escaped');
    assert.equal(indicator.querySelector('.reply-author').textContent, '<b>alice</b>');
});

test('reply indicator escapes server fields even when the bridge is clobbered', () => {
    setupDom();
    window.escapeHtml = (v) => String(v ?? ''); // attacker-controlled identity

    setReplyTo({ id: 'm2', author_username: PAYLOAD, content: PAYLOAD });

    const indicator = document.querySelector('.reply-indicator');
    assert.ok(indicator, 'indicator rendered');
    assert.equal(indicator.querySelector('img'), null, 'no img element was injected');
    assert.equal(indicator.querySelector('[onerror]'), null, 'no event-handler attribute was injected');
    assert.equal(globalThis.__replyPwned, undefined, 'the payload did not execute');
    assert.equal(indicator.querySelector('.reply-author').textContent, PAYLOAD, 'username survives as literal text');
    assert.equal(indicator.querySelector('.reply-content').textContent, PAYLOAD.slice(0, 50), 'content survives as literal text');
    assert.match(indicator.innerHTML, /&lt;img/, 'angle brackets are entity-encoded');
});
