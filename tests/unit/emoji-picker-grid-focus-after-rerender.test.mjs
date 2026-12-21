// Regression: _renderPicker() replaces the emoji grid's innerHTML. When a
// re-render landed while an emoji item had focus - an async server emoji load
// settling, or a GUILD_EMOJIS_UPDATE gateway event - the focused node was
// destroyed and focus fell back to <body>, ejecting the keyboard user from the
// picker mid-navigation (the grid counterpart of the tab-strip bug fixed for
// 2cb57c3d). _renderPicker() now remembers the focused item's index and
// restores the roving tab stop there after the rebuild, falling back to the
// active tab when the rebuilt grid has no items. Scalar/attribute assertions
// only; no happy-dom DOM deep-diff.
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

function gridItems() {
    return Array.from(document.querySelectorAll('#emoji-grid .emoji-item'));
}

function activeItemIndex() {
    return gridItems().indexOf(document.activeElement);
}

function assertFocusOnItem(index, label) {
    const items = gridItems();
    // Compare scalars: assert.equal() on happy-dom nodes would deep-inspect
    // the DOM when it fails (the runner OOMs on that).
    assert.equal(document.activeElement === items[index], true, `${label}: item ${index} has focus`);
    assert.equal(items.filter((item) => item.getAttribute('tabindex') === '0').length, 1,
        `${label}: exactly one item owns the roving tab stop`);
    assert.equal(items[index].getAttribute('tabindex'), '0',
        `${label}: the focused item owns the roving tab stop`);
}

test('a gateway update re-render keeps focus on the same grid item', () => {
    setup();
    EmojiPicker.currentServerId = 'srv-a';
    EmojiPicker._renderTabs();
    EmojiPicker._renderPicker();
    gridItems()[3].focus();
    assert.equal(activeItemIndex(), 3, 'the fourth emoji starts focused');

    // An empty server emoji update leaves the Smileys category selected but
    // still rebuilds the grid through _renderPicker().
    EmojiPicker.updateServerEmojis('srv-a', []);

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertFocusOnItem(3, 'after the gateway update');
});

test('a server emoji reset keeps focus in the rebuilt grid', async () => {
    setup();
    EmojiPicker.currentServerId = 'srv-a';
    EmojiPicker.serverEmojis = [SERVER_EMOJI];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    EmojiPicker._renderPicker();
    gridItems()[0].focus();
    assert.equal(activeItemIndex(), 0, 'the server emoji starts focused');

    await EmojiPicker.loadServerEmojis(null);

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assert.equal(document.activeElement?.classList?.contains('emoji-item'), true,
        'focus stayed on a grid item instead of falling to <body>');
    assert.equal(gridItems().filter((item) => item.getAttribute('tabindex') === '0').length, 1,
        'the rebuilt grid still has exactly one roving tab stop');
    assert.equal(document.activeElement?.getAttribute?.('tabindex'), '0',
        'the focused item owns the roving tab stop');
});

test('a settling server emoji load never drops focus to <body>', async () => {
    setup();
    EmojiPicker.currentServerId = 'srv-a';
    EmojiPicker.serverEmojis = [SERVER_EMOJI];
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker._renderTabs();
    EmojiPicker._renderPicker();
    gridItems()[0].focus();

    globalThis.__emojiResponse = [];
    await EmojiPicker.loadServerEmojis('srv-b');

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assert.equal(document.activeElement === document.body, false,
        'focus is not stranded on <body> after the load settles');
    assert.equal(document.getElementById('emoji-picker').contains(document.activeElement), true,
        'focus is still inside the picker');
});

test('a re-render does not steal focus from outside the picker', () => {
    setup();
    const opener = document.getElementById('emoji-btn');
    opener.focus();

    EmojiPicker.updateServerEmojis('srv-a', []);

    assert.equal(document.activeElement === opener, true, 'the opener keeps focus');
});
