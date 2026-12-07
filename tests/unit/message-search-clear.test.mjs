// Usability regression: the message-search modal's free-text input fed two
// debounced gates (result list + suggestions) but had no clear affordance and
// no Escape-to-clear. Escape only hid the suggestion strip, so a narrow query
// and its stale result rows stayed on screen until the user select-all/Delete'd
// by hand. Clearing must blank the input, cancel BOTH debounces, fence any
// in-flight request and synchronously restore the empty result state -- while
// leaving the active scope button and the current account untouched.
//
// Assertions are scalar/boolean only (counts, attribute strings, value checks)
// -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'user-a' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'srv-1' },
    messages: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.PlexiAPI = {};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/modules/messages/message-ui.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const flush = () => wait(0);

let searchCalls = 0;
function installSearch(responder) {
    searchCalls = 0;
    window.searchMessages = (query) => {
        searchCalls += 1;
        return responder(query);
    };
}

/** Fresh modal per test so the debounce/generation closure cannot leak. */
function openModal() {
    document.getElementById('search-modal')?.remove();
    AppState.currentUser.id = 'user-a';
    window.MessageUI.showSearchModal();
    const modal = document.getElementById('search-modal');
    return {
        modal,
        input: modal.querySelector('#search-input'),
        clear: modal.querySelector('#search-clear, .search-clear'),
        results: modal.querySelector('#search-results'),
        suggestions: modal.querySelector('#search-suggestions'),
    };
}

function type(input, value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function key(input, name) {
    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: name, bubbles: true, cancelable: true,
    }));
}

function resultCount(results) {
    return results.querySelectorAll('.search-result').length;
}

test('message search exposes a labelled clear control next to the input', () => {
    installSearch(async () => []);
    const { clear } = openModal();
    assert.equal(Boolean(clear), true, 'a labelled clear control exists in the search input group');
    assert.equal((clear.getAttribute('aria-label') || '').toLowerCase().includes('clear'), true,
        'clear control carries a localizable aria-label');
});

test('clear control blanks the query, cancels the debounce and re-renders synchronously', async () => {
    installSearch(async () => [{ id: 'm1', content: 'alpha body', channel_id: 'chan-1' }]);
    const { input, clear, results } = openModal();
    type(input, 'alpha');
    await wait(420); // results debounce is 350ms
    assert.equal(resultCount(results), 1, 'precondition: the debounced query rendered a result');
    const callsBefore = searchCalls;

    clear.dispatchEvent(new window.Event('click', { bubbles: true }));

    assert.equal(input.value === '', true, 'clear blanks the search input');
    assert.equal(resultCount(results), 0, 'clear removes stale result rows synchronously');
    assert.equal(results.textContent.includes('Type at least'), true,
        'clear restores the empty-state hint synchronously');

    await wait(420);
    assert.equal(searchCalls === callsBefore, true, 'a cancelled debounce must not fire after clearing');
    assert.equal(resultCount(results), 0, 'no stale rows reappear after the clear');
});

test('Escape clears the query and results instead of only hiding suggestions', async () => {
    installSearch(async () => [{ id: 'm2', content: 'beta body', channel_id: 'chan-1' }]);
    const { input, results } = openModal();
    type(input, 'beta');
    await wait(420);
    assert.equal(resultCount(results), 1, 'precondition: the debounced query rendered a result');

    key(input, 'Escape');

    assert.equal(input.value === '', true, 'Escape blanks the search input');
    assert.equal(resultCount(results), 0, 'Escape clears stale result rows');
    assert.equal(results.textContent.includes('Type at least'), true,
        'Escape restores the empty-state hint');
});

test('clearing preserves scope/account and fences an in-flight response', async () => {
    let resolveSearch;
    installSearch(() => new Promise((resolve) => { resolveSearch = resolve; }));
    const { modal, input, clear, results } = openModal();

    const serverScope = modal.querySelector('[data-scope="server"]');
    serverScope.dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(modal.querySelector('.scope-btn.active')?.dataset.scope === 'server', true,
        'precondition: server-wide scope is selected');

    AppState.currentUser.id = 'user-b';
    input.value = 'private-query';
    key(input, 'Enter');
    assert.equal(typeof resolveSearch === 'function', true, 'the search reached the stub');

    clear.dispatchEvent(new window.Event('click', { bubbles: true }));

    assert.equal(modal.querySelector('.scope-btn.active')?.dataset.scope === 'server', true,
        'the active scope survives clearing');
    assert.equal(AppState.currentUser.id === 'user-b', true,
        'the current account survives clearing');

    resolveSearch([{ id: 'stale', content: 'stale body', channel_id: 'chan-1' }]);
    await flush();
    assert.equal(resultCount(results), 0,
        'an in-flight response cannot repaint the list after clearing');
});
