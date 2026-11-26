// Usability regression: the message-search modal's free-text input must expose
// a programmatic accessible name. A placeholder is only a hint, never a name.
// Assertion is scalar/attribute only -- no happy-dom DOM deep-diff.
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

await import('../../src/js/modules/messages/message-ui.js');

test('message search input exposes a programmatic accessible name', () => {
    document.getElementById('search-modal')?.remove();
    window.searchMessages = async () => [];
    window.MessageUI.showSearchModal();
    const modal = document.getElementById('search-modal');
    const input = modal.querySelector('#search-input');
    assert.ok(input, 'the #search-input element exists');

    const ariaLabel = (input.getAttribute('aria-label') || '').trim();
    const labelledBy = (input.getAttribute('aria-labelledby') || '').trim();
    const labelEl = labelledBy ? document.getElementById(labelledBy) : null;
    const name = ariaLabel || (labelEl ? (labelEl.textContent || '').trim() : '');

    assert.equal(name.length > 0, true,
        '#search-input has a programmatic name via aria-label/aria-labelledby, not just a placeholder');
    assert.equal(/search/i.test(name), true,
        'the programmatic name describes the search action');
    assert.equal((input.getAttribute('placeholder') || '').length > 0, true,
        'the placeholder hint is preserved');
});
