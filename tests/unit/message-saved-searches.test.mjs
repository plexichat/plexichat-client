// Saved searches in the message-search modal: the "Save search" action only
// appears for a non-empty query, the tray lists the caller's entries with an
// empty state, a chip re-runs the saved query under its saved scope, and a
// delete drops the row in place. Scalar/attribute assertions only -- no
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

let savedRows = [];
const savedCalls = { list: 0, create: [], delete: [] };
globalThis.PlexiAPI = {
    listSavedSearches: async () => {
        savedCalls.list += 1;
        return { saved_searches: savedRows.map((row) => ({ ...row })), max: 50 };
    },
    createSavedSearch: async (name, query, scope) => {
        savedCalls.create.push([name, query, scope]);
        const row = { id: `s${savedCalls.create.length + 10}`, name, query, scope };
        savedRows = [row, ...savedRows.filter((item) => item.name !== name)];
        return { success: true, saved_search: row };
    },
    deleteSavedSearch: async (id) => {
        savedCalls.delete.push(String(id));
        savedRows = savedRows.filter((item) => String(item.id) !== String(id));
        return { success: true };
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

let searchCalls = [];
window.searchMessages = async (query, opts) => {
    searchCalls.push({ query, opts });
    return [];
};
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const flush = () => wait(5);

function resetCalls() {
    searchCalls = [];
    savedCalls.create = [];
    savedCalls.delete = [];
}

/** Fresh modal per test so the creation-block closure cannot leak. */
function openModal() {
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return document.getElementById('search-modal');
}

test('save action appears only when the query has content', () => {
    const modal = openModal();
    const input = modal.querySelector('#search-input');
    const save = modal.querySelector('#search-save');

    assert.equal(save.hidden, true, 'hidden while the query is empty');
    input.value = 'hello';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(save.hidden, false, 'shown for a non-empty query');
    input.value = '   ';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(save.hidden, true, 'hidden again for a whitespace-only query');
});

test('empty tray renders the empty state', async () => {
    savedRows = [];
    const modal = openModal();
    await flush();
    assert.match(
        modal.querySelector('#saved-searches-list').textContent,
        /No saved searches yet/,
    );
});

test('saved entries render as chips carrying their scope', async () => {
    savedRows = [{ id: 's1', name: 'images', query: 'has:image', scope: 'server' }];
    const modal = openModal();
    await flush();
    const rows = modal.querySelectorAll('.saved-search-item');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].dataset.savedSearchId, 's1');
    assert.equal(rows[0].querySelector('.saved-search-name').textContent, 'images');
    assert.equal(rows[0].querySelector('.saved-search-scope').textContent, 'server');
});

test('clicking a saved search restores its query and scope and runs it', async () => {
    savedRows = [{ id: 's1', name: 'in server', query: 'alpha', scope: 'server' }];
    resetCalls();
    const modal = openModal();
    await flush();

    modal
        .querySelector('.saved-search-run')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();

    assert.equal(modal.querySelector('#search-input').value, 'alpha');
    const serverBtn = modal.querySelector('.scope-btn[data-scope="server"]');
    assert.equal(serverBtn.classList.contains('active'), true);
    assert.equal(serverBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(searchCalls.length, 1);
    assert.equal(searchCalls[0].query, 'alpha');
    assert.equal(searchCalls[0].opts.serverId, 'srv-1');
});

test('deleting a saved search removes the row without reloading the list', async () => {
    savedRows = [{ id: 's1', name: 'mine', query: 'alpha', scope: 'channel' }];
    resetCalls();
    const modal = openModal();
    await flush();
    const listCallsBefore = savedCalls.list;

    modal
        .querySelector('.saved-search-delete')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();

    assert.deepEqual(savedCalls.delete, ['s1']);
    assert.equal(savedCalls.list, listCallsBefore, 'no second list request');
    assert.equal(modal.querySelectorAll('.saved-search-item').length, 0);
    assert.match(
        modal.querySelector('#saved-searches-list').textContent,
        /No saved searches yet/,
    );
});

test('deleting a saved search keeps keyboard focus in the tray', async () => {
    savedRows = [
        { id: 's1', name: 'first', query: 'alpha', scope: 'channel' },
        { id: 's2', name: 'second', query: 'beta', scope: 'server' },
    ];
    resetCalls();
    const modal = openModal();
    await flush();

    // Remove the first entry: focus must land on the entry that takes its
    // place, not fall to <body> when the tray re-renders.
    const firstDelete = modal.querySelectorAll('.saved-search-delete')[0];
    firstDelete.focus();
    assert.equal(document.activeElement === firstDelete, true, 'precondition: delete focused');
    firstDelete.dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();

    const remaining = modal.querySelectorAll('.saved-search-item');
    assert.equal(remaining.length, 1);
    assert.equal(
        document.activeElement === remaining[0].querySelector('.saved-search-run'),
        true,
        'focus moves to the next entry instead of <body>',
    );

    // Removing the last entry has no neighbour: focus returns to the input.
    const lastDelete = remaining[0].querySelector('.saved-search-delete');
    lastDelete.focus();
    lastDelete.dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();

    assert.equal(modal.querySelectorAll('.saved-search-item').length, 0);
    assert.equal(
        document.activeElement === modal.querySelector('#search-input'),
        true,
        'focus falls back to the search input when the tray empties',
    );
});

test('saving posts the current query and scope and inserts the returned row', async () => {
    savedRows = [];
    resetCalls();
    const modal = openModal();
    await flush();
    const input = modal.querySelector('#search-input');

    input.value = 'has:link';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    modal
        .querySelector('.scope-btn[data-scope="global"]')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
    modal
        .querySelector('#search-save')
        .dispatchEvent(new window.Event('click', { bubbles: true }));
    await flush();

    assert.deepEqual(savedCalls.create, [['has:link', 'has:link', 'global']]);
    const rows = modal.querySelectorAll('.saved-search-item');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].querySelector('.saved-search-scope').textContent, 'global');
});
