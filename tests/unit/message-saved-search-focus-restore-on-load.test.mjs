// UX regression: every open of the message-search modal re-reads the saved
// searches (modal._savedSearchRefresh -> loadSavedSearches). That load
// finishes asynchronously and REPLACES the tray DOM via innerHTML. A keyboard
// user who tabs into the tray while the reload is still in flight (or whose
// focused chip still shows the previous list) loses focus entirely: the
// focused run/delete button is destroyed and focus falls to <body>, restarting
// tab order from the top of the page. The delete path already restores focus
// after its re-render; the load/save re-renders must do the same.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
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

let savedRows = [];
let deferredList = false;
let pendingListResolve = null;
globalThis.PlexiAPI = {
    listSavedSearches: async () => {
        if (deferredList) {
            await new Promise((resolve) => { pendingListResolve = resolve; });
        }
        return { saved_searches: savedRows.map((row) => ({ ...row })), max: 50 };
    },
    createSavedSearch: async (name, query, scope) => {
        const row = { id: 's-new', name, query, scope };
        savedRows = [row, ...savedRows];
        return { success: true, saved_search: row };
    },
    deleteSavedSearch: async (id) => {
        savedRows = savedRows.filter((item) => String(item.id) !== String(id));
        return { success: true };
    },
};
window.PlexiAPI = globalThis.PlexiAPI;
window.searchMessages = async () => [];
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 10); });

function openModalWithRows(rows) {
    savedRows = rows;
    deferredList = false;
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return document.getElementById('search-modal');
}

/** Reopen (starting a deferred reload), focus a chip, then let the load land. */
async function reloadWhileFocused(modal, focusSelector, nextRows) {
    savedRows = nextRows;
    deferredList = true;
    modal.classList.add('hidden');
    window.MessageUI.showSearchModal(); // starts deferred load, focuses input
    const target = modal.querySelector(focusSelector);
    assert.notEqual(target, null, 'precondition: chip to focus exists');
    target.focus();
    assert.equal(document.activeElement === target, true, 'precondition: chip focused before load lands');
    deferredList = false;
    pendingListResolve?.();
    await flush();
    await flush();
}

test('a reload landing while a saved chip has focus restores focus to the same entry and control', async () => {
    const rows = [
        { id: 's1', name: 'first', query: 'alpha', scope: 'channel' },
        { id: 's2', name: 'second', query: 'beta', scope: 'server' },
    ];
    const modal = openModalWithRows(rows);
    await flush();

    await reloadWhileFocused(modal, '.saved-search-item[data-saved-search-id="s2"] .saved-search-delete', rows);

    const restored = modal.querySelector('.saved-search-item[data-saved-search-id="s2"] .saved-search-delete');
    assert.notEqual(restored, null, 'precondition: s2 rendered after reload');
    assert.equal(document.activeElement === restored, true,
        'focus returns to the same delete control on the re-rendered row, not <body>');
    assert.equal(document.activeElement === document.body, false, 'focus did not fall to <body>');
});

test('a reload that drops the focused entry moves focus to the row taking its place', async () => {
    const rows = [
        { id: 's1', name: 'first', query: 'alpha', scope: 'channel' },
        { id: 's2', name: 'second', query: 'beta', scope: 'server' },
    ];
    const modal = openModalWithRows(rows);
    await flush();

    // s2 disappears (deleted on another device); focus must land on the
    // clamped neighbour instead of <body>.
    await reloadWhileFocused(
        modal,
        '.saved-search-item[data-saved-search-id="s2"] .saved-search-run',
        [rows[0]],
    );

    const remaining = modal.querySelectorAll('.saved-search-item');
    assert.equal(remaining.length, 1, 'precondition: only s1 remains');
    assert.equal(
        document.activeElement === remaining[0].querySelector('.saved-search-run'),
        true,
        'focus moves to the clamped neighbour row instead of <body>',
    );
});
