// Usability regression: the message-search scope strip ("This channel" /
// "This server" / "Everywhere") is a segmented control whose selected value
// lived in a closure variable `activeScope`. Closing and reopening the shared
// modal reset the *visible* active button to "This channel" but never reset
// `activeScope`, so the UI showed one scope while searches still ran with the
// previously chosen one (e.g. server-wide instead of channel-only).
//
// Scalar/boolean assertions only (dataset string + search opts ids); no
// happy-dom DOM deep-diff. This file fails on the broken tree.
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
    return Promise.resolve([]);
};

await import('../../src/js/modules/messages/message-ui.js');

const shownScope = () => document.querySelector('.scope-btn.active')?.dataset.scope ?? '';

function submitSearch(query) {
    const input = document.getElementById('search-input');
    input.value = query;
    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
}

test('reopening the search modal re-syncs the scope filter with the shown tab', () => {
    // Start from a fresh modal so no prior state leaks into this test.
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    assert.equal(shownScope(), 'channel', 'baseline: channel scope is shown');

    // The user switches to "This server": both the tab and the applied scope
    // must agree.
    document.querySelector('.scope-btn[data-scope="server"]').click();
    assert.equal(shownScope(), 'server', 'server tab is shown after the click');

    // Close and reopen WITHOUT removing the modal: the real app reuses the one
    // modal element and its closure across opens.
    document.getElementById('search-modal').classList.add('hidden');
    window.MessageUI.showSearchModal();

    assert.equal(shownScope(), 'channel', 'reopening shows the channel tab again');

    // The visible tab now says "This channel", so the search must be
    // channel-scoped. Before the fix `activeScope` was still "server" here.
    submitSearch('hello world');
    assert.equal(shownScope(), 'channel', 'shown tab stays channel after searching');
    assert.equal(lastOpts?.channelId, 'chan-1', 'search uses the shown channel scope');
    assert.equal(lastOpts?.serverId, undefined, 'search no longer uses the previous server scope');
});
