// Regression: several renderers guarded on an escaping binding but then
// called the unrelated `window` bridge, so rendering threw (or, worse,
// interpolated attacker-controlled strings raw) wherever that bridge had not
// been installed:
//
//     // message-renderer.js (reactions)
//     typeof escapeAttribute === 'function' ? window.escapeAttribute(r.emoji) : ...
//     // bot-interaction.js (buttons, select menus)
//     typeof escapeHtml === 'function' ? window.escapeHtml(btn.label) : btn.label
//
// The bridges are only installed as a side effect of importing ui/index.js,
// so any entry point, test, or load order that renders without the full UI
// barrel either threw `TypeError: window.escapeAttribute is not a function`
// (reactions) or emitted bot-controlled labels/custom_ids unescaped into the
// markup (stored XSS via a malicious/compromised bot or server). Both modules
// now call the statically imported escapers directly. These tests render with
// the bridges deliberately absent, mirroring
// tests/unit/ui-markdown-sanitize-guard.test.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// A real origin is required: sanitizeUrl resolves against window.location.origin.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Intentionally do NOT install the `window.escapeHtml` /
// `window.escapeAttribute` / `window.sanitizeUrl` bridges.
globalThis.getAvatarInitials = (name) => String(name || '?').charAt(0).toUpperCase();
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};

const CHANNEL = 'chan-bridge-guard';

function makeAppState(messages, currentUser = { id: 'user-1' }) {
    const state = {
        currentUser,
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: messages },
        lastRead: {},
        messagingSettings: { read_receipts_enabled: true },
    };
    globalThis.AppState = state;
    window.AppState = state;
    return state;
}

const { MessageRenderer } = await import('../../src/js/modules/messages/message-renderer.js');
await import('../../src/js/bot-interaction.js');
const BotInteractionHandler = window.BotInteractionHandler;

function noBridges() {
    assert.equal(typeof window.escapeHtml, 'undefined', 'bridge must stay absent (test is non-vacuous)');
    assert.equal(typeof window.escapeAttribute, 'undefined', 'bridge must stay absent (test is non-vacuous)');
    assert.equal(typeof window.sanitizeUrl, 'undefined', 'bridge must stay absent (test is non-vacuous)');
}

function renderMessage(msg) {
    makeAppState([msg]);
    return MessageRenderer.createMessageElement(msg, [msg], 0, {});
}

test('reactions render with no window escape bridges installed', () => {
    noBridges();
    const now = Date.now();
    const el = renderMessage({
        id: 'r1', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana',
        content: 'react to me', created_at: now,
        reactions: [
            { emoji: '👍', count: 3, me: true },
            { emoji: '🎉', count: 1, me: false },
        ],
    });

    const reactionEls = [...el.querySelectorAll('.reaction')];
    assert.equal(reactionEls.length, 2);
    assert.equal(reactionEls[0].dataset.emoji, '👍');
    assert.equal(reactionEls[0].querySelector('.reaction-count').textContent, '3');
});

test('a quote-breaking reaction emoji cannot escape data-emoji', () => {
    noBridges();
    const el = renderMessage({
        id: 'r2', channel_id: CHANNEL, author_id: 'user-2', author_username: 'ana',
        content: 'evil reaction', created_at: Date.now(),
        reactions: [{ emoji: '" onmouseover="alert(1)', count: 1 }],
    });

    const reaction = el.querySelector('.reaction');
    assert.ok(reaction, 'reaction row rendered');
    assert.equal(reaction.getAttribute('onmouseover'), null, 'no attribute breakout');
    assert.match(reaction.outerHTML, /&quot;/, 'the quote is entity-encoded in the markup');
    assert.equal(el.querySelector('img'), null, 'no element injected');
});

test('author names and content stay escaped with no bridges installed', () => {
    noBridges();
    const el = renderMessage({
        id: 'x1', channel_id: CHANNEL, author_id: 'user-2',
        author_username: '<img src=x onerror=alert(1)>',
        content: '<script>window.__pwned = true</script>', created_at: Date.now(),
    });

    assert.equal(window.__pwned, undefined, 'script tag must not execute');
    assert.equal(el.querySelector('script'), null, 'no script element injected');
    assert.equal(el.querySelector('img'), null, 'no img element injected from username');
    assert.match(el.querySelector('.message-text').textContent, /<script>/, 'content survives as literal text');
});

test('bot buttons escape label and custom_id with no bridges installed', () => {
    noBridges();
    const html = BotInteractionHandler.renderButton({
        label: '"><img src=x onerror=alert(1)>',
        custom_id: 'a" onmouseover="alert(2)',
        style: 1,
    });

    assert.doesNotMatch(html, /<img/, 'label markup is escaped, not injected');
    assert.doesNotMatch(html, /onmouseover="/, 'custom_id cannot break out of the attribute');
    assert.match(html, /&quot;/, 'quotes are entity-encoded');
});

test('bot select menus escape placeholder, values, and labels', () => {
    noBridges();
    const html = BotInteractionHandler.renderSelectMenu({
        custom_id: 's"bad',
        placeholder: '<Pick>',
        options: [{ value: 'v"bad', label: '<evil>' }],
    });

    assert.doesNotMatch(html, /<evil>/, 'option labels are escaped');
    assert.doesNotMatch(html, /<Pick>/, 'placeholder markup is escaped');
    assert.match(html, /&quot;/, 'quotes are entity-encoded');
});
