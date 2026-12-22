// Usability regression: message-search suggestions are debounced, but a
// response that was already in flight was rendered unconditionally. An older,
// slower suggestion fetch could land after a newer one and repaint the
// combobox listbox with hints for a query the user had already replaced.
// Clearing the field had the same hole: a pending response re-opened the
// strip after clear/Escape. The result list is fenced by searchGeneration;
// the suggestion strip needs the same claim check.
//
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });

const { escapeHtml, escapeAttribute } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeAttribute;

globalThis.AppState = {
    currentUser: { id: 'u1' },
    currentChannel: { id: 'chan-1' },
    currentServer: null,
};
window.AppState = globalThis.AppState;
globalThis.formatTimestamp = () => '12:00';
window.formatTimestamp = globalThis.formatTimestamp;
window.PlexiAPI = {};
globalThis.PlexiAPI = window.PlexiAPI;
// Keep the result-list debounce parked forever: this file is about the
// suggestion strip, and a landed result search deliberately collapses it.
window.searchMessages = () => new Promise(() => {});
globalThis.searchMessages = window.searchMessages;

await import('../../src/js/modules/messages/message-ui.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function waitFor(predicate, label) {
    for (let attempt = 0; attempt < 400; attempt += 1) {
        if (predicate()) return;
        await wait(5);
    }
    assert.fail(`timed out waiting for ${label}`);
}

/** Deferred suggestion fetches keyed by the query that started them. */
function installDeferredSuggestions() {
    const pending = new Map();
    window.PlexiAPI.getSearchSuggestions = (query) => new Promise((resolve) => {
        pending.set(query, resolve);
    });
    return pending;
}

function openModal() {
    document.getElementById('search-modal')?.remove();
    document.body.innerHTML = '';
    window.MessageUI.showSearchModal();
    return document.getElementById('search-input');
}

function type(input, value) {
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function suggestionValues() {
    return [...document.querySelectorAll('#search-suggestions .sugg-item')]
        .map((option) => option.dataset.sugg);
}

test('a slower suggestion response cannot overwrite the newest query hints', async () => {
    const pending = installDeferredSuggestions();
    const input = openModal();
    type(input, 'al');
    await waitFor(() => pending.has('al'), 'first suggestion fetch');
    type(input, 'alpha');
    await waitFor(() => pending.has('alpha'), 'second suggestion fetch');

    // The newest query settles first and paints its hints.
    pending.get('alpha')({ suggestions: ['alpha-new'] });
    await waitFor(() => suggestionValues().includes('alpha-new'), 'newest hints to render');

    // The superseded query settles last: its hints must be discarded.
    pending.get('al')({ suggestions: ['al-stale'] });
    await wait(50);
    assert.deepEqual(suggestionValues(), ['alpha-new'],
        'a stale suggestion response must never replace the newest hints');
});

test('clearing the query fences a suggestion response already in flight', async () => {
    const pending = installDeferredSuggestions();
    const input = openModal();
    type(input, 'from:');
    await waitFor(() => pending.has('from:'), 'suggestion fetch');

    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
    assert.equal(input.value, '', 'precondition: Escape cleared the query');

    pending.get('from:')({ suggestions: ['from:alice'] });
    await wait(50);
    assert.deepEqual(suggestionValues(), [],
        'a stale response cannot repopulate the cleared suggestion strip');
    assert.equal(input.getAttribute('aria-expanded'), 'false',
        'a stale response cannot re-expand the cleared combobox');
});
