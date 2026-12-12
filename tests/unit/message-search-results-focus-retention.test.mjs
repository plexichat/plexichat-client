// Regression: the message-search RESULTS widget is a second listbox in the
// same modal (role="listbox" on #search-results, role="option" rows with a
// roving tab stop). renderSearchResults replaces every row node via
// setSafeInnerHtml on each fresh result set -- and its empty branch wipes
// the container outright. The suggestion-strip fix (message-search-
// suggestion-focus-retention) covered renderSuggestions, but nothing
// captured a focused RESULT row first: a debounced updateResults landing
// after the user Tabbed from the input into the results (the same
// keystroke-then-Tab race) detached the focused row and dumped keyboard
// focus on <body>, restarting tab order from the top of the page.
// Focus must be restored to the rebuilt row with the same stable
// data-message-id (regardless of its new position), clamped to the row
// that took its place when that id is gone, handed to the search field
// when the results empty out, and never stolen from outside the list.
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
        rows: () => [...document.querySelectorAll('#search-results .search-result')],
        rowFor: (id) => [...document.querySelectorAll('#search-results .search-result')]
            .find((el) => el.dataset.messageId === id),
    };
}

test('a focused result row keeps focus on the same message id across a rebuild', () => {
    const { rowFor } = openModalWithResults([msg('m1'), msg('m2'), msg('m3')]);
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before rebuild');

    // A fresh result set lands (reordered, changed copy so the identical-
    // render dedupe cannot skip the rebuild) and replaces every row node.
    window.MessageUI.renderSearchResults([
        msg('m3', 'body m3 v2'), msg('m2', 'body m2 v2'), msg('m1', 'body m1 v2'),
    ]);

    const after = rowFor('m2');
    assert.ok(after, 'rebuilt m2 row renders');
    assert.equal(after === before, false, 'row node was rebuilt');
    assert.equal(before.isConnected, false, 'old focused node was detached');
    assert.equal(document.activeElement === after, true,
        'focus restored to the same message id, not <body>');
    assert.equal(after.getAttribute('tabindex'), '0',
        'restored row owns the roving tab stop');
    assert.equal(after.getAttribute('aria-selected'), 'true',
        'restored row is the selected option');
});

test('focus clamps to the row that took the focused row place when its id is gone', () => {
    const { rowFor } = openModalWithResults([msg('m1'), msg('m2'), msg('m3')]);
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before rebuild');

    // m2 vanishes from the new result set; index 1 is now m9.
    window.MessageUI.renderSearchResults([msg('m1', 'body m1 v2'), msg('m9'), msg('m3', 'body m3 v2')]);

    const clamped = rowFor('m9');
    assert.ok(clamped, 'm9 row renders');
    assert.equal(document.activeElement === clamped, true,
        'focus clamped to the replacement row at the same index, not <body>');
    assert.equal(clamped.getAttribute('tabindex'), '0',
        'clamped row owns the roving tab stop');
});

test('emptying the results while a row is focused returns focus to the search field', () => {
    const { input, rowFor } = openModalWithResults([msg('m1'), msg('m2')]);
    const before = rowFor('m2');
    assert.ok(before, 'm2 row renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'm2 row focused before rebuild');

    window.MessageUI.renderSearchResults([]);

    assert.equal(document.querySelectorAll('#search-results .search-result').length, 0,
        'no result rows remain');
    assert.equal(document.activeElement === input, true,
        'focus returned to the search field instead of the wiped row');
});

test('rebuilding results never steals focus from a control outside the list', () => {
    const { input, rows } = openModalWithResults([msg('m1'), msg('m2')]);
    assert.equal(rows().length, 2, 'rows render');
    input.focus();
    assert.equal(document.activeElement === input, true, 'search field focused before rebuild');

    window.MessageUI.renderSearchResults([msg('m7', 'body m7 v2'), msg('m8', 'body m8 v2')]);

    assert.equal(document.activeElement === input, true,
        'focus stayed on the search field and was not stolen into the list');
});
