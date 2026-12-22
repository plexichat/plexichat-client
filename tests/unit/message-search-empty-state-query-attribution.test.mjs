// Usability regression: the message-search empty state echoed the search field
// at PAINT time, not the query that produced the page. A slow search for
// "alpha" could settle after the user had already typed "beta" (the debounce
// for beta had not fired yet), and the miss was then labelled "No messages
// found for beta" -- a query that was never searched. The empty state must
// name the settled query; newer, unsearched text must never be reported as a
// miss. Assertions are scalar/boolean only -- no DOM deep-diff.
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
    currentServer: null,
    messages: {},
    relationships: [],
    members: {},
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
globalThis.PlexiAPI = {};
window.PlexiAPI = globalThis.PlexiAPI;

await import('../../src/js/modules/messages/message-ui.js');

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function openModal() {
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return {
        input: document.getElementById('search-input'),
        results: document.getElementById('search-results'),
        clear: document.getElementById('search-clear'),
    };
}

test('the empty state names the settled query, not text typed while it was in flight', async () => {
    let resolveAlpha;
    window.searchMessages = (query) => {
        if (query === 'alpha') {
            return new Promise((resolve) => { resolveAlpha = resolve; });
        }
        return Promise.resolve([]);
    };
    const { input, results, clear } = openModal();

    input.value = 'alpha';
    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
    // The user keeps typing while alpha is still in flight. beta's debounced
    // search has not started yet, so nothing has searched beta.
    input.value = 'beta';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));

    resolveAlpha([]);
    await flush();
    await flush();

    const text = results.textContent || '';
    assert.equal(text.includes('No messages found for “alpha”'), true,
        'the query that actually settled is echoed');
    assert.equal(text.includes('“beta”'), false,
        'a query that was never searched is not reported as a miss');
    // Cancel beta's pending debounce so the test leaves no timer behind.
    clear.click();
});
