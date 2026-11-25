// Usability/a11y regression: trimming a message-search query back below two
// characters routes through updateResults()'s early-return branch. That branch
// repainted the visible empty-state hint but left TWO stale pieces of feedback
// behind:
//   1. the polite live region still held the previous query's "N results", so a
//      screen reader announced a count for a query that was no longer run; and
//   2. aria-busy stayed "true" when a still-in-flight request from the longer
//      query was superseded (its response is fenced by the generation counter
//      and therefore never reaches the branch that clears the flag).
//
// Assertions are scalar/boolean only (attribute strings, text, counts) -- no
// happy-dom DOM deep-diff.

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

const { SEARCH_LIVE_REGION_ID } = await import(
    '../../src/js/modules/messages/search-live-status.js'
);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function installSearch(responder) {
    window.searchMessages = () => responder();
}

/** Fresh modal per test so the debounce/generation closure cannot leak. */
function openModal() {
    document.getElementById('search-modal')?.remove();
    AppState.currentUser.id = 'user-a';
    window.MessageUI.showSearchModal();
    const modal = document.getElementById('search-modal');
    return {
        input: modal.querySelector('#search-input'),
        results: modal.querySelector('#search-results'),
    };
}

function type(input, value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function resultCount(results) {
    return results.querySelectorAll('.search-result').length;
}

test('trimming the query below two chars clears the last announced count', async () => {
    installSearch(async () => [{ id: 'm1', content: 'alpha body', channel_id: 'chan-1' }]);
    const { input, results } = openModal();

    type(input, 'alpha');
    await wait(420); // results debounce is 350ms
    assert.equal(resultCount(results), 1, 'precondition: the longer query rendered a result');
    const region = document.getElementById(SEARCH_LIVE_REGION_ID);
    assert.equal(region?.textContent, '1 result', 'precondition: its count was announced');

    type(input, 'a');
    await wait(420);

    assert.equal(results.textContent.includes('Type at least'), true,
        'the short-query hint replaces the result rows');
    assert.equal(region.textContent === '', true,
        'the stale count is no longer readable by assistive tech');
});

test('trimming the query below two chars drops aria-busy from a fenced request', async () => {
    installSearch(() => new Promise(() => {})); // never settles
    const { input, results } = openModal();

    type(input, 'alpha');
    await wait(420);
    assert.equal(results.getAttribute('aria-busy'), 'true',
        'precondition: the in-flight request marked the results busy');

    type(input, 'a');
    await wait(420);

    assert.equal(results.hasAttribute('aria-busy'), false,
        'the superseded request cannot leave the results perpetually busy');
    assert.equal(results.textContent.includes('Type at least'), true,
        'the hint replaces the spinner');
});
