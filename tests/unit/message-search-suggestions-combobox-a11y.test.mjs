// UX-ZA323 regression: the message-search suggestion popup is a combobox
// listbox. Its input advertises combobox state and its hints are options with
// an explicit selected state. Scalar attribute assertions only, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'chan-1' },
    currentServer: null,
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
window.PlexiAPI = {};
globalThis.PlexiAPI = window.PlexiAPI;
window.searchMessages = async () => [];
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openSuggestions() {
    document.body.innerHTML = '';
    window.MessageUI.showSearchModal();
    const input = document.getElementById('search-input');
    input.value = 'from:';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(250);
    return {
        input,
        list: document.getElementById('search-suggestions'),
        options: [...document.querySelectorAll('#search-suggestions .sugg-item')],
    };
}

test('search input is a combobox controlling a listbox of suggestion options', async () => {
    const { input, list, options } = await openSuggestions();
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.equal(input.getAttribute('aria-autocomplete'), 'list');
    assert.equal(input.getAttribute('aria-controls'), 'search-suggestions');
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    assert.equal(list.getAttribute('role'), 'listbox');
    assert.equal(list.getAttribute('aria-label'), 'Search suggestions');
    assert.equal(options.length > 0, true);
    assert.equal(options.every((o) => o.getAttribute('role') === 'option'), true);
    assert.equal(options.every((o) => o.getAttribute('aria-selected') === 'false'), true);
});

test('aria-expanded collapses when the suggestion list is hidden', async () => {
    const { input } = await openSuggestions();
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await wait(250);
    assert.equal(input.getAttribute('aria-expanded'), 'false');
    assert.equal(document.getElementById('search-suggestions').classList.contains('hidden'), true);
});
