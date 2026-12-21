/**
 * UX regression: a failed artifacts list load was a dead end.
 *
 * loadArtifacts() painted "Failed to load …" into #artifacts-list but offered
 * no recovery action. The only way back was to close and reopen the pane (or
 * switch channel), which drops the reader's filters/scroll context. Both
 * failure branches now mount a Retry control that re-runs the same scoped load
 * in place: the loading paint replaces it synchronously (so a second
 * activation cannot start a duplicate fetch), the active search/type/sort
 * state is reused, a repeated failure lands focus on the fresh Retry, and a
 * success hands focus back to the search field that owns the list.
 *
 * Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const state = {
    currentUser: { id: 'user-1' },
    currentServer: { id: 'server-1' },
    currentChannel: { id: 'chan-1', channel_type: 'text', server_id: 'server-1' },
};
globalThis.AppState = state;
window.AppState = state;
window.showToast = () => {};

// Queue one getArtifacts outcome per call; record the filters each call sent.
function installApi(outcomes) {
    const calls = [];
    window.PlexiAPI = {
        baseUrl: 'https://api.example',
        getToken: () => 'token',
        request: async () => ({}),
        getArtifacts: (filters) => {
            calls.push(filters);
            const next = outcomes.shift();
            return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
        },
    };
    return calls;
}

const ARTIFACT = {
    id: 'art-1',
    artifact_type: 'upload',
    title: 'notes.txt',
    summary: '',
    payload: { filename: 'notes.txt', size: 12, content_type: 'text/plain' },
    created_at: 0,
    author_username: 'alice',
};

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

function mount() {
    document.body.innerHTML =
        '<aside id="artifacts-pane"></aside>' +
        '<div id="artifacts-capability-notice" class="hidden"></div>' +
        '<div id="artifacts-type-filter" role="tablist"></div>' +
        '<input id="artifacts-search" />' +
        '<select id="artifacts-sort"></select>' +
        '<div id="artifacts-list" aria-live="polite"></div>';
    ArtifactsPane.init();
    return document.getElementById('artifacts-list');
}

function retry() {
    return document.querySelector('#artifacts-list .artifacts-load-retry');
}

const flush = async () => {
    for (let i = 0; i < 8; i += 1) {
        await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
};

test('a failed load offers an announced in-place Retry instead of a dead end', async () => {
    const list = mount();
    installApi([{ error: { message: 'offline <b>503</b>' } }]);

    await ArtifactsPane.refresh();

    assert.match(list.textContent, /Failed to load: offline <b>503<\/b>/, 'failure copy is shown and escaped');
    assert.equal(list.querySelector('b'), null, 'server markup is never live');
    const btn = retry();
    assert.ok(btn, 'the failure is recoverable without closing the pane');
    assert.equal(btn.tagName, 'BUTTON', 'Retry is a real button');
    assert.equal(btn.getAttribute('type'), 'button', 'Retry cannot submit a form');
    assert.match(btn.className, /\bbtn\b/, 'Retry uses the shared button styling');
    assert.match(btn.className, /\bbtn-secondary\b/, 'Retry uses the secondary button styling');
    assert.equal(btn.getAttribute('aria-label'), 'Retry loading artifacts', 'Retry is named for assistive tech');
    assert.equal(btn.textContent.trim(), 'Retry', 'Retry label is visible');
});

test('Retry re-runs the same scoped load once, shows progress and preserves filter state', async () => {
    const list = mount();
    const search = document.getElementById('artifacts-search');
    search.value = 'notes';
    const calls = installApi([
        { error: { message: 'offline' } },
        { items: [ARTIFACT] },
    ]);

    await ArtifactsPane.refresh();
    const firstFilters = calls[0];
    assert.ok(retry(), 'error state mounted');

    const btn = retry();
    btn.click();
    // The loading paint replaces the control synchronously: progress is
    // visible before the request settles, and a queued second activation on
    // the detached node cannot start a duplicate fetch.
    btn.click();
    assert.match(list.textContent, /Loading artifacts…/, 'the retry paints its loading state');
    assert.equal(calls.length, 2, 'exactly one retry request was issued');

    await flush();

    assert.deepEqual(calls[1], firstFilters, 'the retry reuses the same scope, sort and filters');
    assert.equal(search.value, 'notes', 'typed search text survives the retry');
    assert.equal(retry(), null, 'the error state is gone after a successful retry');
    assert.equal(list.querySelectorAll('.artifact-card').length, 1, 'the retried load renders the artifact');
    assert.equal(document.activeElement === search, true, 'focus returns to the search field that owns the list');
});

test('a repeated failure keeps exactly one live Retry and focuses it', async () => {
    mount();
    installApi([
        { error: { message: 'offline' } },
        { error: { message: 'still offline' } },
    ]);

    await ArtifactsPane.refresh();
    const first = retry();
    first.click();
    await flush();

    const second = retry();
    assert.ok(second, 'the second failure still offers Retry');
    assert.notEqual(second, first, 'the stale control is replaced, not stacked');
    assert.equal(document.querySelectorAll('.artifacts-load-retry').length, 1, 'retries never stack');
    assert.equal(document.activeElement, second, 'focus moves to the fresh Retry instead of <body>');
});

test('a thrown transport failure gets the same retry path', async () => {
    mount();
    installApi([new Error('network down'), { items: [ARTIFACT] }]);

    await ArtifactsPane.refresh();
    assert.match(document.getElementById('artifacts-list').textContent, /Failed to load artifacts\./);
    const btn = retry();
    assert.ok(btn, 'a rejected request is retryable too');

    btn.click();
    await flush();
    assert.equal(document.querySelectorAll('.artifact-card').length, 1, 'the retry recovers from a rejection');
});
