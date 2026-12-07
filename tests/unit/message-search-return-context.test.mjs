// UX regression: opening a message-search result hides the modal, and the
// next showSearchModal() unconditionally reset everything -- the query was
// blanked, the scope strip was forced back to "This channel", the result
// rows were replaced with the empty placeholder, and the results scroll
// position was dropped. A user who opens a result, realizes it is not the
// right one, and returns to the search had to retype the query, re-pick the
// scope, wait for a fresh search, and scroll back to their place.
//
// The fix takes a one-shot snapshot (query, scope, scrollTop) when a result
// is opened and restores it on the next open only. A plain close/reopen
// keeps the deliberate fresh-open reset.
// Scalar assertions only (values, counts, attributes) -- no DOM deep-diff.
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

let lastOpts = null;
window.searchMessages = (_query, opts) => {
    lastOpts = opts;
    return Promise.resolve([{
        id: 'msg-1', channel_id: 'chan-1', server_id: 'srv-1',
        author_username: 'ann', content: 'needle body', created_at: 1718452800000,
    }]);
};
window.scrollToMessage = () => {};

await import('../../src/js/modules/messages/message-ui.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function openFreshModal() {
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return {
        modal: document.getElementById('search-modal'),
        input: document.getElementById('search-input'),
        results: document.getElementById('search-results'),
        clearBtn: document.getElementById('search-clear'),
    };
}

function submit(input, query) {
    input.value = query;
    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
}

const shownScope = () => document.querySelector('.scope-btn.active')?.dataset.scope ?? '';
const renderedIds = (results) => [...results.querySelectorAll('.search-result')].map((row) => row.dataset.messageId);

test('reopening search after opening a result restores query, scope, rows and scroll', async () => {
    const { modal, input, results, clearBtn } = openFreshModal();

    // Pick the server scope, then run a search under it.
    document.querySelector('.scope-btn[data-scope="server"]').click();
    submit(input, 'needle');
    await flush();
    await flush();
    assert.equal(lastOpts?.serverId, 'srv-1', 'precondition: search ran server-scoped');
    assert.deepEqual(renderedIds(results), ['msg-1'], 'precondition: result row rendered');

    // The user scrolls the list, then opens the result (modal hides).
    results.scrollTop = 42;
    results.querySelector('.search-result').click();
    await flush();
    assert.equal(modal.classList.contains('hidden'), true, 'precondition: opening a result hides the modal');

    // Returning to the search must restore the context they left behind.
    window.MessageUI.showSearchModal();
    assert.equal(input.value, 'needle', 'query is preserved when returning from an opened result');
    assert.equal(shownScope(), 'server', 'scope filter is preserved when returning from an opened result');
    assert.deepEqual(renderedIds(results), ['msg-1'], 'result rows are preserved instead of the empty placeholder');
    assert.equal(results.scrollTop, 42, 'results scroll position is preserved');
    assert.equal(clearBtn.hidden, false, 'clear button stays visible for the preserved query');
});

test('a plain close/reopen still starts a fresh search (snapshot is one-shot)', async () => {
    const { modal, input, results } = openFreshModal();
    submit(input, 'needle');
    await flush();
    await flush();
    assert.deepEqual(renderedIds(results), ['msg-1'], 'precondition: result row rendered');

    // Dismiss through the close control, NOT by opening a result.
    modal.querySelector('[data-close]').dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(modal.classList.contains('hidden'), true, 'precondition: modal dismissed');

    window.MessageUI.showSearchModal();
    assert.equal(input.value, '', 'fresh open still clears the query');
    assert.equal(shownScope(), 'channel', 'fresh open still defaults to the channel scope');
    assert.deepEqual(renderedIds(results), [], 'fresh open still clears previous result rows');
});
