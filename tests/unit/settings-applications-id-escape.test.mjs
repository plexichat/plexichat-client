// Regression: loadApplications() escaped icon_emoji and the data-app-id
// attribute but interpolated the displayed `id` text raw into innerHTML.
// A server-controlled id ending in markup became live elements.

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

let apps = [];
const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getMyApplications = async () => apps;
const { loadApplications } = await import('../../src/js/settings/applications/index.js');

test('server-provided id is escaped in the displayed ID text', async () => {
    document.body.innerHTML = '<div id="applications-list"></div>';
    // slice(-8) of this id is exactly `<i>X</i>`, an 8-character HTML payload.
    apps = [{ id: '12345678<i>X</i>', name: 'Evil' }];

    await loadApplications();

    const meta = document.querySelector('.application-meta');
    assert.ok(meta, 'meta row rendered');
    assert.equal(meta.querySelector('i'), null, 'injected markup must be inert');
    const idSpan = [...meta.querySelectorAll('span')].find((s) => s.textContent.startsWith('ID:'));
    assert.ok(idSpan, 'ID label rendered');
    assert.ok(idSpan.textContent.includes('<i>X</i>'), 'payload is rendered as literal text');
    assert.ok(idSpan.innerHTML.includes('&lt;i&gt;'), 'payload was escaped in markup');
});
