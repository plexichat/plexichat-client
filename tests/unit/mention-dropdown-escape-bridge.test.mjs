// Regression: the mention autocomplete dropdown and renderMentions() reached
// escaping/URL sanitization through the mutable `window.escapeHtml`,
// `window.escapeAttribute` and `window.sanitizeUrl` globals. Those are plain
// writable properties installed by ui/index.js; a clobbered `sanitizeUrl`
// let a server-controlled avatar_url keep its quotes and break out of
// `style="background-image: url("...")"` into a live event-handler attribute.
// The module now calls the statically imported helpers directly, so the
// output is safe no matter what a page script does to the globals.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';

// Clobber the bridges BEFORE importing the module so it cannot lean on them.
const identity = (v) => String(v ?? '');
window.escapeHtml = identity;
window.escapeAttribute = identity;
window.sanitizeUrl = identity;

await import('../../src/js/mentions.js');
const MentionAutocomplete = window.MentionAutocomplete;

function dropdown() {
    let el = document.getElementById('mention-autocomplete');
    if (!el) {
        el = document.createElement('div');
        el.id = 'mention-autocomplete';
        document.body.appendChild(el);
    }
    el.innerHTML = '';
    return el;
}

const AVATAR = 'https://evil.example/a" onmouseover="globalThis.__mentionPwned=1';
const NAME = '<img src=x onerror="globalThis.__mentionPwned=1">';

test('dropdown avatar URL cannot break out of the style attribute with clobbered bridges', () => {
    const el = dropdown();
    MentionAutocomplete.matches = [{ id: 'u1', username: 'alice', avatar_url: AVATAR }];
    MentionAutocomplete.selectedIndex = 0;

    MentionAutocomplete.render();

    assert.equal(el.querySelector('[onmouseover]'), null, 'no injected event-handler attribute');
    assert.equal(globalThis.__mentionPwned, undefined, 'the payload did not execute');
    const avatar = el.querySelector('.mention-avatar');
    assert.ok(avatar, 'avatar cell rendered');
    assert.equal(avatar.getAttribute('onmouseover'), null, 'style attribute did not break out');
    assert.match(avatar.getAttribute('style'), /background-image/, 'the intended background still renders');
});

test('display names are entity-encoded with clobbered bridges', () => {
    const el = dropdown();
    MentionAutocomplete.matches = [{ id: 'u2', username: NAME, avatar_url: '' }];
    MentionAutocomplete.selectedIndex = 0;

    MentionAutocomplete.render();

    assert.equal(el.querySelector('img'), null, 'no img element injected from the username');
    assert.equal(el.querySelector('[onerror]'), null, 'no event-handler attribute injected');
    assert.equal(globalThis.__mentionPwned, undefined);
    assert.match(el.innerHTML, /&lt;img/, 'the name is entity-encoded');
});

test('renderMentions escapes member names with clobbered bridges', () => {
    const state = {
        currentUser: { id: 'me' },
        currentServer: { id: 's1' },
        members: { s1: [{ user_id: '42', username: NAME }] },
        relationships: [],
        roles: {},
    };
    globalThis.AppState = state;
    window.AppState = state;

    const html = window.renderMentions('<@42>');

    assert.doesNotMatch(html, /<img/, 'name markup is escaped');
    assert.match(html, /&lt;img/, 'angle brackets are entity-encoded');
    assert.equal(globalThis.__mentionPwned, undefined);
});
