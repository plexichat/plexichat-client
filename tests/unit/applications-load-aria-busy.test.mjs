// Regression: loadApplications() replaced the applications list with an
// inline loading placeholder, then painted the fetched rows over it, but
// never marked the container busy or announced a status. Assistive tech
// could read stale rows mid-fetch and had no signal that a load was in
// flight. The list must be aria-busy while the request is pending and
// settle back to false on every completion path.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

win.renderInlineLoading = (msg) => `<span class="pcx-loading-message">${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};

let resolveApps;
let pending;
function armDeferred() {
    pending = new Promise((resolve) => { resolveApps = resolve; });
}

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getMyApplications = () => pending;
const { loadApplications } = await import('../../src/js/settings/applications/index.js');

function freshList() {
    document.body.innerHTML = '<div id="applications-list"></div>';
    return document.getElementById('applications-list');
}

test('applications list is aria-busy during the fetch and clears it on settle', async () => {
    const list = freshList();
    armDeferred();
    const loading = loadApplications();
    assert.equal(list.getAttribute('aria-busy'), 'true', 'list is busy while the request is in flight');
    assert.ok(list.querySelector('.pcx-loading-message'), 'loading placeholder is shown');

    resolveApps([{ id: 'app-1', name: 'App One' }]);
    await loading;
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy cleared once rows settle');
    assert.ok(list.querySelector('.application-card'), 'fetched rows were rendered');
});

test('applications list clears aria-busy on an empty result and on a refusal', async () => {
    const emptyList = freshList();
    armDeferred();
    const empty = loadApplications();
    assert.equal(emptyList.getAttribute('aria-busy'), 'true');
    resolveApps([]);
    await empty;
    assert.equal(emptyList.getAttribute('aria-busy'), 'false', 'empty settle clears busy');

    const failedList = freshList();
    armDeferred();
    const failed = loadApplications();
    assert.equal(failedList.getAttribute('aria-busy'), 'true');
    resolveApps({ error: { message: 'denied' } });
    await failed;
    assert.equal(failedList.getAttribute('aria-busy'), 'false', 'error settle clears busy');
});
