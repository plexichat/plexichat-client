// Usability regression: the message-search modal debounced keystrokes, but it
// never fenced the *in-flight* request. Two searches could overlap (type a
// query, keep typing past the debounce, or press Enter while an earlier fetch
// was still pending) and the older, slower response was rendered last, so the
// result list silently showed a query the user had already replaced. The same
// closure survives same-tab account switches, so an in-flight response from
// account A could also paint into account B's freshly opened modal.
//
// Assertions are scalar/boolean only (message ids, attribute strings) -- no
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

/** Fresh modal per test so the debounce/generation closure cannot leak. */
function openModal() {
    document.getElementById('search-modal')?.remove();
    window.MessageUI.showSearchModal();
    return {
        input: document.getElementById('search-input'),
        results: document.getElementById('search-results'),
    };
}

/** A searchMessages stub that exposes one controllable promise per query. */
function installDeferredSearch() {
    const pending = new Map();
    window.searchMessages = (query) => {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        pending.set(query, { resolve, reject, promise });
        return promise;
    };
    return pending;
}

function submit(input, query) {
    input.value = query;
    input.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Enter', bubbles: true, cancelable: true,
    }));
}

function renderedIds(results) {
    return [...results.querySelectorAll('.search-result')].map((row) => row.dataset.messageId);
}

test('a slower superseded search cannot overwrite the newest query results', async () => {
    const pending = installDeferredSearch();
    const { input, results } = openModal();
    AppState.currentUser.id = 'user-a';

    submit(input, 'alpha-query');
    submit(input, 'beta-query');
    assert.ok(pending.has('alpha-query') && pending.has('beta-query'),
        'both searches left the input and reached the stub');

    // The newer query settles first.
    pending.get('beta-query').resolve([{ id: 'new-beta', content: 'beta body' }]);
    await flush();
    assert.deepEqual(renderedIds(results), ['new-beta'], 'newest results render');

    // The older query settles last: it must be discarded, not painted.
    pending.get('alpha-query').resolve([{ id: 'old-alpha', content: 'alpha body' }]);
    await flush();
    assert.deepEqual(renderedIds(results), ['new-beta'],
        'a stale in-flight response must never replace the newer result list');
});

test('an in-flight search cannot paint into a different account after a switch', async () => {
    const pending = installDeferredSearch();
    const { input, results } = openModal();

    AppState.currentUser.id = 'user-a';
    submit(input, 'account-a-query');
    assert.ok(pending.has('account-a-query'), 'search started under account A');

    // Same-tab account switch: the modal/closure is reused.
    AppState.currentUser.id = 'user-b';

    pending.get('account-a-query').resolve([{ id: 'from-account-a', content: 'secret' }]);
    await flush();
    assert.deepEqual(renderedIds(results), [],
        'account A results must not be shown after switching to account B');
});
