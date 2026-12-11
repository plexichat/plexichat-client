// Regression: the message-search suggestion strip is a combobox listbox
// whose options are real <button>s. Rebuilding the strip
// (renderSuggestions replaces every option node via innerHTML) while an
// option holds focus detached that option and dumped keyboard focus on
// <body>; picking the focused option hid the strip without handing focus
// back to the combobox search field; and the input blur timer collapsed
// the strip under an option that had just taken focus. Focus must be
// restored to the same suggestion (matched by its stable data-sugg value)
// on rebuild, returned to the search field on pick/collapse, and never
// stolen from a control outside the strip -- mirroring the share-panel
// pick refocus in plexistash/workspace.js and the saved-search tray
// restore earlier in this same modal.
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

// Deferred suggestion fetches: each call parks until the test resolves it,
// so a rebuild can be landed while an option already holds focus (the
// keystroke-then-Tab race).
let pendingSuggestions = [];
function installDeferredSuggestions() {
    pendingSuggestions = [];
    window.PlexiAPI.getSearchSuggestions = () => new Promise((resolve) => {
        pendingSuggestions.push(resolve);
    });
}

async function openWithSuggestions(items, query = 'fr') {
    document.getElementById('search-modal')?.remove();
    document.body.innerHTML = '';
    installDeferredSuggestions();
    window.MessageUI.showSearchModal();
    const input = document.getElementById('search-input');
    input.value = query;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => pendingSuggestions.length === 1, 'first suggestion fetch');
    pendingSuggestions.shift()({ suggestions: items });
    await waitFor(
        () => document.querySelectorAll('#search-suggestions .sugg-item').length === items.length,
        'suggestion options to render',
    );
    return {
        input,
        list: document.getElementById('search-suggestions'),
        options: () => [...document.querySelectorAll('#search-suggestions .sugg-item')],
        optionFor: (value) => [...document.querySelectorAll('#search-suggestions .sugg-item')]
            .find((b) => b.dataset.sugg === value),
    };
}

test('a focused suggestion keeps focus on the same value across a rebuild', async () => {
    const { input, optionFor } = await openWithSuggestions(['from:', 'has:image']);
    const before = optionFor('has:image');
    assert.ok(before, 'has:image option renders');
    before.focus();
    assert.equal(document.activeElement === before, true, 'option focused before rebuild');

    // A fetch issued for a later keystroke lands after focus moved into
    // the strip and rebuilds every option node.
    input.value = 'has:';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    await waitFor(() => pendingSuggestions.length === 1, 'second suggestion fetch');
    pendingSuggestions.shift()({ suggestions: ['from:', 'has:image', 'mentions:'] });

    await waitFor(() => document.activeElement?.dataset?.sugg === 'has:image',
        'focus to be restored to the rebuilt has:image option');
    const after = optionFor('has:image');
    assert.equal(Boolean(after), true, 'rebuilt option renders');
    assert.equal(after === before, false, 'option node was rebuilt');
    assert.equal(before.isConnected, false, 'old focused node was detached');
    assert.equal(document.activeElement === after, true,
        'focus restored to the same suggestion value, not <body>');
});

test('picking a focused suggestion returns focus to the search field', async () => {
    const { input, optionFor } = await openWithSuggestions(['from:alice', 'has:image']);
    const alice = optionFor('from:alice');
    assert.ok(alice, 'from:alice option renders');
    alice.focus();
    assert.equal(document.activeElement === alice, true, 'option focused before pick');

    alice.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(input.value, 'from:alice', 'picked suggestion fills the search field');
    assert.equal(input.getAttribute('aria-expanded'), 'false', 'strip collapses on pick');
    assert.equal(document.activeElement === input, true,
        'focus returned to the combobox search field instead of the hidden option');
});

test('picking a suggestion that never held focus does not steal focus', async () => {
    const { optionFor } = await openWithSuggestions(['from:alice', 'has:image']);
    const scopeBtn = document.querySelector('.scope-btn[data-scope="server"]');
    assert.ok(scopeBtn, 'scope button renders');
    scopeBtn.focus();
    assert.equal(document.activeElement === scopeBtn, true, 'scope button focused before pick');

    const alice = optionFor('from:alice');
    alice.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(document.activeElement === scopeBtn, true,
        'focus was not stolen from the scope button');
});

test('the blur timer does not collapse the strip under a focused option', async () => {
    // A one-character query keeps the debounced results search on its
    // short-query path, so the only collapse that can fire is the blur one.
    const { input, optionFor } = await openWithSuggestions(['from:', 'has:image'], 'f');
    const option = optionFor('has:image');
    assert.ok(option, 'has:image option renders');
    option.focus();
    assert.equal(document.activeElement === option, true, 'option focused');

    // Blurring the input arms the 200ms collapse; focus now lives inside
    // the strip, so the collapse must stand down.
    await wait(300);

    assert.equal(document.activeElement === option, true, 'focus stayed on the option');
    assert.equal(input.getAttribute('aria-expanded'), 'true', 'strip stayed expanded');
});
