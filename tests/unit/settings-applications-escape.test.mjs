// A stored-XSS regression: the applications list rendered the user-editable
// `icon_emoji` field as raw HTML and dropped `app.id` raw into an attribute.
// A hostile value (set through the create/edit form and echoed by the API)
// became live markup. loadApplications() must escape both sinks.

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

const PAYLOAD = '<img src=x onerror="window.__pwned=1">';
const BAD_ID = '1" onmouseover="window.__pwned=1';

let apps = [];
// applications/index.js imports PlexiAPI as a module binding, so patch the
// shared object rather than a window/global stub.
const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getMyApplications = async () => apps;

const { loadApplications } = await import('../../src/js/settings/applications/index.js');

test('server-provided icon_emoji and id are escaped in the applications list', async () => {
    document.body.innerHTML = '<div id="applications-list"></div>';
    apps = [{ id: BAD_ID, name: 'Evil', icon_emoji: PAYLOAD }];

    await loadApplications();

    assert.equal(win.__pwned, undefined, 'no injected handler may run');
    const list = document.getElementById('applications-list');
    const card = list.querySelector('.application-card');
    assert.ok(card, 'the app card rendered');
    assert.equal(
        card.dataset.appId,
        BAD_ID,
        'data-app-id holds a single literal value, not a broken-out attribute',
    );
    assert.equal(card.getAttribute('onmouseover'), null, 'no attribute was injected via id');

    const icon = card.querySelector('.application-icon');
    assert.equal(icon.querySelector('img'), null, 'icon markup is inert, not a live element');
    assert.ok(icon.innerHTML.includes('&lt;img'), 'payload markup was escaped');
});

test('an app with no icon still renders the trusted default glyph', async () => {
    document.body.innerHTML = '<div id="applications-list"></div>';
    apps = [{ id: 42, name: 'Plain' }];

    await loadApplications();

    const icon = document.querySelector('.application-icon');
    assert.ok(icon.querySelector('i.ph-robot'), 'default robot glyph is preserved');
});
