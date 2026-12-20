// UX regression: the message-search modal (and its saved-search closure) is
// reused across same-tab account switches. A save/delete request started for
// the previous account can settle after the switch: without an owner check the
// response inserted its chip into the new account's tray, filtered the new
// tray's rows, moved focus there, and announced "Search saved." / "Saved
// search deleted." for an operation the signed-in account never ran. Every
// mutation response is dropped once the account it was issued for is gone.
//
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
let pendingCreate = null;
let pendingDelete = null;
globalThis.PlexiAPI = {
    listSavedSearches: async () => ({
        saved_searches: savedRows.map((row) => ({ ...row })),
        max: 50,
    }),
    createSavedSearch: async () => new Promise((resolve) => { pendingCreate = resolve; }),
    deleteSavedSearch: async () => new Promise((resolve) => { pendingDelete = resolve; }),
};
window.PlexiAPI = globalThis.PlexiAPI;
window.searchMessages = async () => [];
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 10); });

/** Fresh modal per test so the creation-block closure cannot leak. */
function openModal(accountId) {
    AppState.currentUser = { id: accountId };
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return document.getElementById('search-modal');
}

/** Same-tab account switch on the reused modal element (and closure). */
function switchTo(modal, accountId) {
    AppState.currentUser = { id: accountId };
    modal.classList.add('hidden');
    window.MessageUI.showSearchModal();
}

function rowIds(modal) {
    return [...modal.querySelectorAll('.saved-search-item')]
        .map((row) => row.dataset.savedSearchId);
}

test('an in-flight save for the previous account cannot insert into the new tray', async () => {
    savedRows = [{ id: 'a1', name: 'a-private', query: 'a-query', scope: 'channel' }];
    const modal = openModal('user-a');
    await flush();
    assert.deepEqual(rowIds(modal), ['a1'], 'precondition: account A row rendered');

    const input = modal.querySelector('#search-input');
    input.value = 'a-new';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    modal.querySelector('#search-save').click();

    // Same-tab switch while A's create is still in flight.
    savedRows = [{ id: 'b1', name: 'b-private', query: 'b-query', scope: 'channel' }];
    switchTo(modal, 'user-b');
    await flush();
    assert.deepEqual(rowIds(modal), ['b1'], 'precondition: account B tray loaded');

    pendingCreate({ success: true, saved_search: { id: 'a2', name: 'a-new', query: 'a-new', scope: 'channel' } });
    await flush();

    assert.deepEqual(rowIds(modal), ['b1'],
        'the previous account save must not insert a chip into the new tray');
    assert.doesNotMatch(modal.querySelector('#saved-searches-status').textContent, /Search saved/,
        'the previous account save must not announce success in the new tray');
});

test('an in-flight delete for the previous account cannot announce in the new tray', async () => {
    savedRows = [{ id: 'a1', name: 'a-private', query: 'a-query', scope: 'channel' }];
    const modal = openModal('user-a');
    await flush();
    modal.querySelector('.saved-search-delete').click();

    savedRows = [{ id: 'b1', name: 'b-private', query: 'b-query', scope: 'channel' }];
    switchTo(modal, 'user-b');
    await flush();
    assert.deepEqual(rowIds(modal), ['b1'], 'precondition: account B tray loaded');

    pendingDelete({ success: true });
    await flush();

    assert.deepEqual(rowIds(modal), ['b1'],
        'the previous account delete must not filter the new tray');
    assert.doesNotMatch(modal.querySelector('#saved-searches-status').textContent, /deleted/i,
        'the previous account delete must not announce success in the new tray');
});
