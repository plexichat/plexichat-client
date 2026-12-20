// UX regression: the message-search modal (and its saved-search closure) is
// reused across same-tab account switches. Every open re-reads the saved
// searches, but the tray kept the previous account's chips until the new list
// landed: they stayed visible, runnable and deletable while the request was in
// flight -- and forever when it rejected, since the error path only writes the
// status line. Drop rows owned by another account as soon as the load starts;
// a same-account reload keeps its rows so the focus-restore path can put focus
// back on the re-rendered chip.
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
let deferredList = false;
let pendingList = null;
globalThis.PlexiAPI = {
    listSavedSearches: async () => {
        if (deferredList) {
            await new Promise((resolve, reject) => { pendingList = { resolve, reject }; });
        }
        return { saved_searches: savedRows.map((row) => ({ ...row })), max: 50 };
    },
    createSavedSearch: async () => ({ success: true }),
    deleteSavedSearch: async () => ({ success: true }),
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

function rowIds(modal) {
    return [...modal.querySelectorAll('.saved-search-item')]
        .map((row) => row.dataset.savedSearchId);
}

test('an account switch drops the previous account rows as soon as the load starts', async () => {
    savedRows = [{ id: 'a1', name: 'a-private', query: 'a-query', scope: 'channel' }];
    const modal = openModal('user-a');
    await flush();
    assert.deepEqual(rowIds(modal), ['a1'], 'precondition: account A row rendered');

    // Same-tab account switch; the modal element and closure are reused.
    savedRows = [{ id: 'b1', name: 'b-private', query: 'b-query', scope: 'channel' }];
    deferredList = true;
    AppState.currentUser = { id: 'user-b' };
    modal.classList.add('hidden');
    window.MessageUI.showSearchModal(); // starts B's load; stays pending

    assert.deepEqual(rowIds(modal), [],
        'account A rows must not stay live while account B list loads');

    // A rejecting load must not bring them back either.
    pendingList.reject(new Error('network down'));
    deferredList = false;
    pendingList = null;
    await flush();

    assert.deepEqual(rowIds(modal), [],
        'account A rows stay gone when account B load rejects');
    assert.match(modal.querySelector('#saved-searches-status').textContent,
        /Could not load saved searches/);

    // A later successful load paints only account B's rows.
    modal.classList.add('hidden');
    window.MessageUI.showSearchModal();
    await flush();
    assert.deepEqual(rowIds(modal), ['b1']);
});

test('a same-account reload keeps its rows while in flight', async () => {
    savedRows = [{ id: 'a1', name: 'first', query: 'alpha', scope: 'channel' }];
    const modal = openModal('user-a');
    await flush();
    assert.deepEqual(rowIds(modal), ['a1'], 'precondition: row rendered');

    savedRows = [{ id: 'a2', name: 'second', query: 'beta', scope: 'server' }];
    deferredList = true;
    modal.classList.add('hidden');
    window.MessageUI.showSearchModal();

    assert.deepEqual(rowIds(modal), ['a1'],
        'same-account reload keeps rows so focus can be restored');

    pendingList.resolve();
    deferredList = false;
    pendingList = null;
    await flush();
    await flush();
    assert.deepEqual(rowIds(modal), ['a2']);
});
