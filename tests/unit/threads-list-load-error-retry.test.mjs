// Honest empty states: the threads pane painted "No threads yet." whenever the
// active-list request came back empty -- including when it FAILED, because
// fetchThreadsForChannel() swallowed both the resolved {error} result and a
// thrown request into []. A server error or an offline tab therefore read as an
// empty channel. The pane now keeps the polite "Loading threads..." line while
// the request is in flight, renders a retryable error row on failure, and only
// shows the empty copy once a load actually settled empty. Retrying in place
// keeps focus in the list instead of dropping it on <body>.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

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

globalThis.AppState = {
    currentUser: { id: 'user-threads-load' },
    currentChannel: { id: 'chan-load' },
    currentServer: { id: 'srv-load' },
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

// 'error-object': PlexiAPI resolves {error}; 'throw': the request rejects;
// 'pending': the request stays in flight; 'ok' / 'empty': it settles.
let mode = 'error-object';
let calls = 0;
let resolvePending;
const pending = new Promise((resolve) => { resolvePending = resolve; });

globalThis.PlexiAPI = {
    listChannelThreads: async () => {
        calls += 1;
        if (mode === 'error-object') return { error: { message: 'boom <b>503</b>' } };
        if (mode === 'throw') throw new Error('offline <i>503</i>');
        if (mode === 'pending') return pending;
        if (mode === 'empty') return [];
        return [{ id: 't-loaded', name: 'Loaded thread', message_count: 2 }];
    },
    listArchivedThreads: async () => [],
};
window.PlexiAPI = globalThis.PlexiAPI;
window.showToast = () => {};

const { showThreadsPane } = await import('../../src/js/features/thread.js');

const flush = async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
};

function mountApp() {
    document.body.innerHTML = '<div class="app-container"></div>';
}

const list = () => document.getElementById('threads-list');

test('a failed load (resolved {error}) is a retryable error row, not an empty list', async () => {
    mountApp();
    mode = 'error-object';
    calls = 0;
    await showThreadsPane();

    assert.equal(list().getAttribute('aria-live'), 'polite', 'the list stays a polite live region');
    assert.match(list().textContent, /Could not load threads/);
    assert.doesNotMatch(list().textContent, /No threads yet/, 'a failure is never painted as an empty channel');

    const retry = list().querySelector('.threads-list-retry');
    assert.ok(retry, 'the error row offers a Retry control');
    assert.equal(retry.tagName, 'BUTTON');
    assert.equal(retry.getAttribute('type'), 'button', 'Retry cannot submit a form');
    assert.match(retry.className, /\bbtn\b/, 'Retry uses the shared button styling');
});

test('a thrown request is also a retryable error row', async () => {
    mountApp();
    mode = 'throw';
    calls = 0;
    await showThreadsPane();

    assert.match(list().textContent, /Could not load threads/);
    assert.doesNotMatch(list().textContent, /No threads yet/);
    assert.ok(list().querySelector('.threads-list-retry'));
});

test('an in-flight load reads as loading, never as empty', async () => {
    mountApp();
    mode = 'pending';
    calls = 0;
    const opening = showThreadsPane();
    await flush();

    assert.match(list().textContent, /Loading threads/);
    assert.doesNotMatch(list().textContent, /No threads yet|Could not load/,
        'neither the empty nor the error copy is claimed before the request settles');

    resolvePending([{ id: 't-pending', name: 'After pending', message_count: 1 }]);
    await opening;
    assert.match(list().textContent, /After pending/);
});

test('Retry re-runs the request in place and renders the rows on success', async () => {
    mountApp();
    mode = 'error-object';
    calls = 0;
    await showThreadsPane();
    const firstRetry = list().querySelector('.threads-list-retry');
    assert.ok(firstRetry);

    mode = 'ok';
    firstRetry.click();
    await flush();

    assert.equal(calls, 2, 'Retry issued exactly one new request');
    assert.match(list().textContent, /Loaded thread/);
    assert.equal(list().querySelector('.threads-list-retry'), null, 'the error row is gone after success');
    assert.equal(document.activeElement === list(), true, 'focus is parked on the surviving list region');
});

test('a Retry that fails again keeps a focused Retry control', async () => {
    mountApp();
    mode = 'error-object';
    calls = 0;
    await showThreadsPane();
    const firstRetry = list().querySelector('.threads-list-retry');
    firstRetry.click();
    await flush();

    const secondRetry = list().querySelector('.threads-list-retry');
    assert.ok(secondRetry, 'the retryable row survives a repeated failure');
    assert.equal(calls, 2);
    assert.equal(document.activeElement === secondRetry, true, 'focus follows the re-rendered Retry control');
});

test('a settled empty load is the only path that says there are no threads', async () => {
    mountApp();
    mode = 'empty';
    calls = 0;
    await showThreadsPane();

    assert.match(list().textContent, /No threads yet/);
    assert.equal(list().querySelector('.threads-list-retry'), null, 'no error row for a real empty result');
});
