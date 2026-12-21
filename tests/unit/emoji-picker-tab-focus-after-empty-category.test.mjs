// Regression: rebuilding the emoji category strip replaces its innerHTML.
// When the active category emptied while its tab was focused (a server emoji
// load settling empty, or a gateway update removing every server emoji),
// _reconcileCategory() picked a new category, the focused tab node was
// destroyed, and focus fell back to <body> - ejecting the keyboard user from
// the picker mid-navigation. _renderTabs() now remembers that focus was in the
// strip and restores it onto the rebuilt active tab. Scalar/attribute
// assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.PlexiAPI = {
    getServerEmojis() {
        return globalThis.__emojiResponse;
    },
};

const { EmojiPicker, clearPickerHtmlCache } = await import('../../src/js/ui/pickers.js');

const SERVER_EMOJI = {
    id: '1',
    name: 'party',
    url: 'https://cdn.example/party.png',
    available: true,
};

function setup() {
    document.body.innerHTML =
        '<button id="emoji-btn">emoji</button>' +
        '<div id="emoji-picker" class="hidden">' +
          '<div id="emoji-category-tabs"></div><div id="emoji-grid"></div>' +
        '</div>';
    EmojiPicker.element = document.getElementById('emoji-picker');
    clearPickerHtmlCache();
    EmojiPicker.currentServerId = null;
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker.serverEmojis = [];
    EmojiPicker.loadingServerEmojis = false;
}

function tab(category) {
    return document.querySelector(
        `#emoji-category-tabs .emoji-tab[data-category="${category}"]`,
    );
}

function activeTabStop() {
    return document.querySelector('#emoji-category-tabs .emoji-tab[tabindex="0"]');
}

function assertFocusOnTab(category) {
    const stop = activeTabStop();
    assert.equal(stop?.dataset.category, category, `the ${category} tab owns the tab stop`);
    // Compare scalars: assert.equal() on happy-dom nodes would deep-inspect
    // the DOM when it fails (the runner OOMs on that).
    assert.equal(document.activeElement === stop, true, `focus was restored to the ${category} tab`);
    const focusedCategory = document.activeElement?.dataset?.category ?? null;
    assert.equal(focusedCategory, category, `focus attribute matches the ${category} tab`);
}

test('focus stays in the strip when a server emoji load settles empty', async () => {
    setup();
    EmojiPicker.currentServerId = 'srv-a';
    EmojiPicker.serverEmojis = [SERVER_EMOJI];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    tab('Server').focus();
    assert.equal(document.activeElement === tab('Server'), true, 'the Server tab starts focused');

    globalThis.__emojiResponse = [];
    await EmojiPicker.loadServerEmojis('srv-b');

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertFocusOnTab('Smileys');
});

test('focus stays in the strip when a gateway update empties the Server category', () => {
    setup();
    EmojiPicker.currentServerId = 'srv-a';
    EmojiPicker.serverEmojis = [SERVER_EMOJI];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    tab('Server').focus();

    EmojiPicker.updateServerEmojis('srv-a', []);

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertFocusOnTab('Smileys');
});

test('a settling load does not steal focus from outside the picker', async () => {
    setup();
    const opener = document.getElementById('emoji-btn');
    opener.focus();

    globalThis.__emojiResponse = [];
    await EmojiPicker.loadServerEmojis('srv-c');

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assert.equal(document.activeElement === opener, true, 'focus outside the picker is untouched');
});
