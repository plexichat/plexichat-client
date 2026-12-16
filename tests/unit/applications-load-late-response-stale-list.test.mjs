// Regression: loadApplications() painted whatever getMyApplications()
// returned whenever it landed, with no generation or account guard. The
// reused settings list therefore let a slow response from a superseded load
// (settings reopened while the first fetch was still in flight) or from the
// previous account (same-tab account switch) overwrite the current list
// with the previous context's applications. Sibling reused-list loaders
// (server emoji/invites/webhooks/bans/audit log, applications token panel)
// already fence on a generation counter plus the captured account.
//
// Scalar/text assertions only -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};

globalThis.AppState = { currentUser: { id: 'user-a' } };

const fetches = [];
function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getMyApplications = () => {
    const d = deferred();
    fetches.push(d);
    return d.promise;
};
const { loadApplications } = await import('../../src/js/settings/applications/index.js');

function reset() {
    AppState.currentUser = { id: 'user-a' };
    fetches.length = 0;
    document.body.innerHTML = '<div id="applications-list">previous-list</div>';
    return document.getElementById('applications-list');
}

test('a late applications response from a superseded load does not paint', async () => {
    const list = reset();
    const first = loadApplications();
    const second = loadApplications();

    fetches[1].resolve([{ id: 'app-b', name: 'MARKER_B_APP' }]);
    await second;
    fetches[0].resolve([{ id: 'app-a', name: 'MARKER_A_APP' }]);
    await first;

    assert.ok(list.textContent.includes('MARKER_B_APP'), 'the newest load paints its rows');
    assert.equal(list.textContent.includes('MARKER_A_APP'), false,
        'the superseded load must not overwrite the reopened list');
    assert.equal(list.getAttribute('aria-busy'), 'false',
        'the newest load still owns the busy flag');
});

test('a late applications response for the previous account does not paint', async () => {
    const list = reset();
    const pending = loadApplications();
    AppState.currentUser = { id: 'user-b' };
    fetches[0].resolve([{ id: 'app-a', name: 'MARKER_A_APP' }]);
    await pending;

    assert.equal(list.textContent.includes('MARKER_A_APP'), false,
        'the previous account applications must not resurface');
    assert.ok(list.textContent.includes('Loading applications...'),
        'the switched load still owns the list (loading state, not stale rows)');
});

test('a current applications load still paints its rows', async () => {
    const list = reset();
    PlexiAPI.getMyApplications = async () => [{ id: 'app-a', name: 'MARKER_A_APP' }];
    try {
        await loadApplications();
    } finally {
        PlexiAPI.getMyApplications = () => {
            const d = deferred();
            fetches.push(d);
            return d.promise;
        };
    }

    assert.ok(list.textContent.includes('MARKER_A_APP'),
        'a load for the still-current account paints normally');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy clears on settle');
});
