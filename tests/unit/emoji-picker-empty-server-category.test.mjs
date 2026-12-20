// Regression: the emoji category strip derives its selected tab from
// currentCategory, and a server emoji load used to leave that on 'Server'
// even when the load settled with no emojis (empty list, failed request or a
// reset). The Server tab is not rendered in that case, so the picker painted
// an empty grid with zero aria-selected tabs and zero roving tab stops:
// _focusActiveTab() found nothing, keyboard focus never entered the picker,
// and the unicode categories were unreachable. Scalar/attribute assertions on
// the rendered tabs; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const emojiCalls = [];
globalThis.PlexiAPI = {
    getServerEmojis(serverId) {
        emojiCalls.push(serverId);
        return globalThis.__emojiResponse;
    },
};

const { EmojiPicker, clearPickerHtmlCache } = await import('../../src/js/ui/pickers.js');

function setup() {
    document.body.innerHTML =
        '<div id="emoji-picker" class="hidden">' +
          '<div id="emoji-category-tabs"></div><div id="emoji-grid"></div>' +
        '</div>';
    clearPickerHtmlCache();
    EmojiPicker.currentServerId = null;
    EmojiPicker.currentCategory = 'Smileys';
    EmojiPicker.serverEmojis = [];
    EmojiPicker.loadingServerEmojis = false;
}

function tabs() {
    return Array.from(document.querySelectorAll('#emoji-category-tabs .emoji-tab'));
}

function selectedTabs() {
    return tabs().filter((tab) => tab.getAttribute('aria-selected') === 'true');
}

function tabStops() {
    return tabs().filter((tab) => tab.getAttribute('tabindex') === '0');
}

function assertOneActiveTab(category) {
    const selected = selectedTabs();
    const stops = tabStops();
    assert.equal(selected.length, 1, 'exactly one tab is selected');
    assert.equal(stops.length, 1, 'exactly one tab is the roving tab stop');
    assert.equal(selected[0], stops[0], 'the selected tab owns the tab stop');
    assert.equal(selected[0].dataset.category, category);
    assert.ok(
        document.querySelectorAll('#emoji-grid .emoji-item').length > 0,
        'the grid rendered items for the active category',
    );
}

test('an empty server emoji list falls back to a rendered unicode category', async () => {
    setup();
    globalThis.__emojiResponse = [];
    await EmojiPicker.loadServerEmojis('srv-empty');

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertOneActiveTab('Smileys');
});

test('a failed server emoji request falls back to a rendered unicode category', async () => {
    setup();
    globalThis.__emojiResponse = { error: { message: 'network down' } };
    await EmojiPicker.loadServerEmojis('srv-fail');

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertOneActiveTab('Smileys');
});

test('resetting the picker while Server is active falls back to a rendered tab', async () => {
    setup();
    EmojiPicker.currentCategory = 'Server';
    EmojiPicker.serverEmojis = [
        { id: '1', name: 'party', url: 'https://cdn.example/party.png', available: true },
    ];
    await EmojiPicker.loadServerEmojis(null);

    assert.equal(EmojiPicker.currentCategory, 'Smileys');
    assertOneActiveTab('Smileys');
});

test('a non-empty server emoji list keeps the Server tab active', async () => {
    setup();
    globalThis.__emojiResponse = [
        { id: '1', name: 'party', url: 'https://cdn.example/party.png', available: true },
    ];
    await EmojiPicker.loadServerEmojis('srv-full');

    assert.equal(EmojiPicker.currentCategory, 'Server');
    assertOneActiveTab('Server');
});
