// Saved-searches tray: the empty line used to be painted before the list
// request settled and even after it failed, so a slow or broken load read as
// "No saved searches yet." -- the same failure/emptiness conflation the other
// list surfaces avoid. It also never said how to save one and announced
// nothing through the tray's polite status region. This asserts the settled
// states: loading while in flight, an explanatory (announced) empty state
// once loaded empty, and a retryable error instead of a false empty state.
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
let listMode = 'rows';
let pendingList = null;
globalThis.PlexiAPI = {
    listSavedSearches: async () => {
        if (listMode === 'defer') {
            await new Promise((resolve) => { pendingList = resolve; });
        }
        if (listMode === 'error') return { error: { message: 'boom' } };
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

/** Fresh modal per test so the saved-search closure state cannot leak. */
function openModal() {
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return document.getElementById('search-modal');
}

const trayText = (modal) => String(modal.querySelector('#saved-searches-list').textContent);

test('a pending list reads as loading, not as an empty tray', async () => {
    listMode = 'defer';
    const modal = openModal();
    const tray = modal.querySelector('#saved-searches-list');

    assert.match(String(tray.textContent), /Loading saved searches/,
        'an in-flight load must not claim the tray is empty');
    assert.doesNotMatch(String(tray.textContent), /No saved searches yet/,
        'the empty claim waits for the response');

    listMode = 'rows';
    savedRows = [];
    pendingList?.();
    await flush();
    assert.match(trayText(modal), /No saved searches yet/,
        'the settled empty state replaces the loading line');
});

test('an empty tray explains how to save one and announces it politely', async () => {
    savedRows = [];
    listMode = 'rows';
    const modal = openModal();
    await flush();

    const text = trayText(modal);
    assert.match(text, /No saved searches yet/, 'keeps the familiar empty line');
    assert.match(text, /Save search/, 'names the action that populates the tray');

    const status = modal.querySelector('#saved-searches-status');
    assert.equal(status.getAttribute('aria-live'), 'polite', 'status region is polite');
    assert.match(String(status.textContent), /No saved searches yet/,
        'the settled empty state is announced through the status region');
});

test('a failed list is a retryable error, never a false empty tray', async () => {
    listMode = 'error';
    const modal = openModal();
    await flush();

    assert.doesNotMatch(trayText(modal), /No saved searches yet/,
        'a failed request is not an empty account');
    assert.match(trayText(modal), /Could not load saved searches/,
        'the tray names the failure');
    const retry = modal.querySelector('.saved-searches-retry');
    assert.notEqual(retry, null, 'the failure offers a retry action');

    savedRows = [{ id: 's1', name: 'mine', query: 'alpha', scope: 'channel' }];
    listMode = 'rows';
    retry.dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();
    await flush();

    assert.equal(modal.querySelectorAll('.saved-search-item').length, 1,
        'retry paints the loaded entries');
    assert.doesNotMatch(trayText(modal), /Could not load saved searches/,
        'the error line is gone once the retry succeeds');
});

test('a populated tray carries no empty or loading line', async () => {
    savedRows = [{ id: 's1', name: 'mine', query: 'alpha', scope: 'channel' }];
    listMode = 'rows';
    const modal = openModal();
    await flush();

    assert.equal(modal.querySelectorAll('.saved-search-item').length, 1, 'precondition: a row rendered');
    assert.doesNotMatch(trayText(modal), /No saved searches yet|Loading saved searches/,
        'the state line only exists for an empty tray');
});
