// Regression: the global message-search branch discarded a structured {error}
// page. searchMessages() fell through to the local/legacy path, returned [],
// and the UI always rendered "No messages found." -- a failing backend was
// indistinguishable from an empty result set. The fix lets that error reach
// the caller so the existing distinct search-error state is rendered.
// Assertions are scalar/boolean only (text, attributes, counts).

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

const state = {
    currentUser: { id: 'user-a' },
    currentChannel: { id: 'chan-1' },
    currentServer: { id: 'srv-1' },
    messages: {},
    relationships: [],
    members: {},
};
globalThis.AppState = state;
window.AppState = state;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;

// Both endpoints return calm, non-throwing responses: the ONLY failure signal
// is the {error} page. Before the fix it was swallowed, so searchMessages()
// returned [] and the modal rendered the empty state.
globalThis.PlexiAPI = {
    searchMessagesGlobal: async () => ({ error: { message: 'backend exploded' } }),
    searchMessages: async () => [],
};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/modules/messages/message-state.js');
await import('../../src/js/modules/messages/message-ui.js');

const MessageState = window.MessageState;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function openModal() {
    document.getElementById('search-modal')?.remove();
    state.currentUser.id = 'user-a';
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

test('global search {error} surfaces the distinct failure state, not the empty message', async () => {
    // Wire the same bridge messages.js installs at app runtime.
    window.searchMessages = (...args) => MessageState.searchMessages(...args);
    const { input, results } = openModal();

    type(input, 'alpha');
    await wait(420); // results debounce is 350ms

    const text = results.textContent || '';
    assert.equal(text.includes('Search is unavailable'), true,
        'the distinct search-error message is rendered');
    assert.equal(text.includes('No messages found'), false,
        'a failed search is not mislabeled as zero results');
    assert.equal(results.getAttribute('aria-busy'), 'false',
        'the completed error state is not left busy');
});

test('searchMessages propagates the global {error} to its caller', async () => {
    let caught = null;
    try {
        await MessageState.searchMessages('beta');
    } catch (e) {
        caught = e;
    }
    assert.equal(caught instanceof Error, true,
        'the {error} page is not swallowed by the fallback path');
    assert.equal(String(caught?.message).includes('backend exploded'), true,
        'the surfaced error carries the backend failure detail');
});
