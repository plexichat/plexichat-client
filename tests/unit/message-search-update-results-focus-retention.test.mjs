// Regression: renderSearchResults guards its own rebuild (message-search-
// results-focus-retention), but the debounced updateResults path wipes the
// rows BEFORE that guard ever runs: showElementLoading replaces the whole
// container with a spinner the moment a search starts (and the short-query
// and error branches wipe it outright). A user who types, Tabs into a
// result row within the 350ms debounce window, and then has the search
// fire loses the focused row to the spinner -- focus lands on <body>, and
// when the fresh results render, the render-time capture finds nothing
// focused inside the list to restore. Capture the focused row in
// updateResults before any wipe, park focus on the owning search field
// while the rows are gone, and restore the rebuilt row (same stable
// data-message-id, roving tab stop) when results land; empty/error landings
// keep focus on the search field. Focus outside the list is never stolen,
// including focus the user moves elsewhere while a search is in flight.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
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

const msg = (id, content = `body ${id}`) => ({
    id,
    channel_id: 'chan-1',
    author_username: 'alice',
    content,
    created_at: '2026-01-01T00:00:00Z',
});

function openModalWithResults(items) {
    document.getElementById('search-modal')?.remove();
    document.body.innerHTML = '';
    window.MessageUI.showSearchModal();
    window.MessageUI.renderSearchResults(items);
    return {
        input: document.getElementById('search-input'),
        closeBtn: document.querySelector('#search-modal [data-close]'),
        rowFor: (id) => [...document.querySelectorAll('#search-results .search-result')]
            .find((el) => el.dataset.messageId === id),
    };
}

// Enter on the search field runs updateResults immediately (the same code
// the debounced input gate calls), which is the racy landing point.
// Poll briefly so the async search stub and render settle deterministically.
async function settle(predicate) {
    for (let i = 0; i < 50 && !predicate(); i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

function runSearchNow(input) {
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

test('a focused row survives the loading-spinner wipe when fresh results land', async () => {
    const { input, rowFor } = openModalWithResults([msg('m1'), msg('m2'), msg('m3')]);
    let calls = 0;
    window.searchMessages = async () => {
        calls++;
        return [msg('m3', 'body m3 v2'), msg('m2', 'body m2 v2'), msg('m1', 'body m1 v2')];
    };
    globalThis.searchMessages = window.searchMessages;
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before search fires');
    input.value = 'alice';

    runSearchNow(input);
    await settle(() => calls > 0 && rowFor('m2') && rowFor('m2') !== before);

    const after = rowFor('m2');
    assert.ok(after, 'rebuilt m2 row renders');
    assert.equal(after === before, false, 'row node was rebuilt');
    assert.equal(document.activeElement === after, true,
        'focus restored across the spinner wipe to the same message id, not <body>');
    assert.equal(after.getAttribute('tabindex'), '0',
        'restored row owns the roving tab stop');
    assert.equal(after.getAttribute('aria-selected'), 'true',
        'restored row is the selected option');
});

test('empty results after the spinner wipe leave focus on the search field, not <body>', async () => {
    const { input, rowFor } = openModalWithResults([msg('m1'), msg('m2')]);
    let calls = 0;
    window.searchMessages = async () => { calls++; return []; };
    globalThis.searchMessages = window.searchMessages;
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before search fires');
    input.value = 'alice';

    runSearchNow(input);
    await settle(() => calls > 0 && document.querySelectorAll('#search-results .search-result').length === 0
        && document.getElementById('search-results')?.textContent?.includes('No messages found'));

    assert.equal(document.querySelectorAll('#search-results .search-result').length, 0,
        'no result rows remain');
    assert.equal(document.activeElement === input, true,
        'focus parked on the search field instead of <body> after the wipe');
});

test('a failed search after the spinner wipe leaves focus on the search field, not <body>', async () => {
    const { input, rowFor } = openModalWithResults([msg('m1'), msg('m2')]);
    let calls = 0;
    window.searchMessages = async () => { calls++; throw new Error('backend down'); };
    globalThis.searchMessages = window.searchMessages;
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before search fires');
    input.value = 'alice';

    runSearchNow(input);
    await settle(() => calls > 0 && document.querySelectorAll('#search-results .search-result').length === 0
        && document.getElementById('search-results')?.textContent?.includes('Search is unavailable'));

    assert.equal(document.activeElement === input, true,
        'focus parked on the search field instead of <body> after the error wipe');
});

test('an in-flight search never steals focus from a control outside the list', async () => {
    const { input, closeBtn, rowFor } = openModalWithResults([msg('m1'), msg('m2')]);
    let calls = 0;
    window.searchMessages = async () => {
        calls++;
        return [msg('m7', 'body m7 v2'), msg('m8', 'body m8 v2')];
    };
    globalThis.searchMessages = window.searchMessages;
    assert.ok(rowFor('m1'), 'rows render');
    assert.ok(closeBtn, 'close button renders');
    closeBtn.focus();
    assert.equal(document.activeElement === closeBtn, true, 'close button focused before search fires');
    input.value = 'alice';

    runSearchNow(input);
    await settle(() => calls > 0 && !!rowFor('m7'));

    assert.equal(document.activeElement === closeBtn, true,
        'focus stayed on the close button and was not stolen into the rebuilt list');
});
