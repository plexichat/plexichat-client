// Regression: the message-search suggestion strip is the combobox's
// listbox. Collapsing it (display:none via the hidden class) while an
// option holds focus hides the focused option with it and dumps keyboard
// focus on <body>. renderSuggestions guards its own rebuild and picking
// an option hands focus back, but the debounced update paths funnel
// through setSearchSuggestionsExpanded(false) with no such guard: a
// search landing (success or error) after the user Tabbed into a
// suggestion during the debounce/flight window, and the empty-query
// updateSuggestions branch, both collapsed the strip around the focused
// option. Parking on the owning search field inside the collapse helper
// covers every landing; focus outside the strip is never stolen. The
// blur timer already stands down when focus is inside the strip.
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
window.searchMessages = async () => [];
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

const msg = (id) => ({
    id,
    channel_id: 'chan-1',
    author_username: 'alice',
    content: `body ${id}`,
    created_at: '2026-01-01T00:00:00Z',
});

// Deferred results fetches: each search parks until the test settles it,
// so a landing can be delivered while an option already holds focus (the
// type-then-Tab race, same shape as the updateResults spinner race).
async function openWithSuggestions({ failSearch = false } = {}) {
    document.getElementById('search-modal')?.remove();
    document.body.innerHTML = '';
    const pendingSearches = [];
    window.PlexiAPI.getSearchSuggestions = async () => ({ suggestions: ['from:alice', 'has:image'] });
    globalThis.PlexiAPI = window.PlexiAPI;
    window.searchMessages = () => new Promise((resolve, reject) => {
        pendingSearches.push(failSearch ? () => reject(new Error('backend down')) : () => resolve([msg('m1')]));
    });
    globalThis.searchMessages = window.searchMessages;
    window.MessageUI.showSearchModal();
    const input = document.getElementById('search-input');
    input.value = 'fr';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(
        () => document.querySelectorAll('#search-suggestions .sugg-item').length === 2,
        'suggestion options to render',
    );
    return {
        input,
        pendingSearches,
        optionFor: (value) => [...document.querySelectorAll('#search-suggestions .sugg-item')]
            .find((b) => b.dataset.sugg === value),
    };
}

test('a search landing that collapses the strip parks focus on the search field', async () => {
    const { input, optionFor, pendingSearches } = await openWithSuggestions();
    const option = optionFor('has:image');
    assert.ok(option, 'has:image option renders');
    option.focus();
    assert.equal(document.activeElement === option, true, 'option focused before the landing');

    // The debounced search (350ms gate) fires while the option holds focus.
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => pendingSearches.length >= 1, 'results fetch to be issued');
    pendingSearches[pendingSearches.length - 1]();

    await waitFor(() => document.querySelectorAll('#search-results .search-result').length === 1,
        'fresh results to render');
    await waitFor(() => input.getAttribute('aria-expanded') === 'false', 'strip to collapse');

    assert.equal(document.activeElement === input, true,
        'focus parked on the combobox search field, not the hidden option or <body>');
});

test('a failed search landing that collapses the strip parks focus on the search field', async () => {
    const { input, optionFor, pendingSearches } = await openWithSuggestions({ failSearch: true });
    const option = optionFor('has:image');
    assert.ok(option, 'has:image option renders');
    option.focus();
    assert.equal(document.activeElement === option, true, 'option focused before the landing');

    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => pendingSearches.length >= 1, 'results fetch to be issued');
    pendingSearches[pendingSearches.length - 1]();

    await waitFor(() => document.getElementById('search-results')?.textContent?.includes('Search is unavailable'),
        'error state to render');
    await waitFor(() => input.getAttribute('aria-expanded') === 'false', 'strip to collapse');

    assert.equal(document.activeElement === input, true,
        'focus parked on the combobox search field after the error landing');
});

test('an empty-query suggestion update does not collapse around a focused option', async () => {
    const { input, optionFor } = await openWithSuggestions();
    const option = optionFor('has:image');
    assert.ok(option, 'has:image option renders');

    // Clearing the field arms the 150ms suggestions gate; Tabbing into a
    // still-visible option before it fires is the stranded-focus race.
    input.value = '';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    option.focus();
    assert.equal(document.activeElement === option, true, 'option focused before the gate fires');

    await waitFor(() => input.getAttribute('aria-expanded') === 'false', 'strip to collapse');

    assert.equal(document.activeElement === input, true,
        'focus parked on the combobox search field, not the hidden option');
});

test('a collapsing landing never steals focus from a control outside the strip', async () => {
    const { input, pendingSearches } = await openWithSuggestions();
    const scopeBtn = document.querySelector('.scope-btn[data-scope="server"]');
    assert.ok(scopeBtn, 'scope button renders');
    scopeBtn.focus();
    assert.equal(document.activeElement === scopeBtn, true, 'scope button focused before the landing');

    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => pendingSearches.length >= 1, 'results fetch to be issued');
    pendingSearches[pendingSearches.length - 1]();

    await waitFor(() => document.querySelectorAll('#search-results .search-result').length === 1,
        'fresh results to render');
    await waitFor(() => input.getAttribute('aria-expanded') === 'false', 'strip to collapse');

    assert.equal(document.activeElement === scopeBtn, true,
        'focus stayed on the scope button and was not stolen into the search field');
});
