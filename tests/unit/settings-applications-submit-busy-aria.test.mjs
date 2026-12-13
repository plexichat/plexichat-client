// Regression: the Settings -> Applications Save and Regenerate-token
// buttons disable themselves and swap in a spinner label while their async
// request is in flight, but never exposed that state to assistive tech. A
// disabled control is silent, so the "Saving..."/"Regenerating..." swap was
// invisible to screen readers. Sibling settings submit handlers (profile
// edit, data export, passkeys) set aria-busy on the control for the whole
// flight and clear it on every settle path; these two must do the same.
// Scalar/attribute assertions only (no happy-dom DOM deep-diff).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;
globalThis.confirm = () => true;
win.confirm = globalThis.confirm;

win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};
win.copyToClipboard = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
globalThis.PlexiAPI = PlexiAPI;
win.PlexiAPI = PlexiAPI;

let resolveCreate;
let resolveRegenerate;
PlexiAPI.createApplication = () => new Promise((res) => { resolveCreate = res; });
PlexiAPI.regenerateBotToken = () => new Promise((res) => { resolveRegenerate = res; });
PlexiAPI.getBotToken = () => Promise.resolve({ token: 'existing-token' });
PlexiAPI.getMyApplications = () => Promise.resolve([]);

const { setupApplicationHandlers, showBotToken } = await import('../../src/js/settings/applications/index.js');

const tick = () => new Promise((r) => setTimeout(r, 0));

function mountForm() {
    document.body.innerHTML = `
        <div id="app-form-container">
            <form id="app-form">
                <input type="text" id="app-name" value="My Bot">
                <textarea id="app-description"></textarea>
                <input type="text" id="app-icon-emoji">
                <input type="checkbox" id="cap-public-bot">
                <input type="checkbox" id="cap-message-read">
                <input type="checkbox" id="cap-slash-commands">
                <input type="checkbox" id="cap-interaction-components">
                <div id="app-form-error" role="alert" aria-live="assertive"></div>
                <button type="submit" id="save-app-btn">Save</button>
            </form>
        </div>
        <div id="applications-list"></div>`;
    setupApplicationHandlers();
    return document.getElementById('save-app-btn');
}

function mountTokenPanel() {
    document.body.innerHTML = `
        <section id="applications-section" class="settings-section active">
            <div id="app-token-container">
                <span id="bot-token-value"></span>
                <p id="bot-token-onetime-hint" class="form-help hidden"></p>
                <button id="copy-token-btn" type="button">Copy</button>
                <button id="reveal-token-btn" type="button">Reveal</button>
                <button id="regenerate-token-btn" type="button">Regenerate</button>
            </div>
        </section>`;
    setupApplicationHandlers();
    return document.getElementById('regenerate-token-btn');
}

test('Save application button is aria-busy in flight and clears it on success', async () => {
    const btn = mountForm();

    document.getElementById('app-form').dispatchEvent(
        new win.Event('submit', { bubbles: true, cancelable: true }),
    );
    await tick();

    assert.equal(btn.disabled, true, 'save is disabled in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'save exposes busy state in flight');
    assert.equal(btn.textContent.includes('Saving'), true, 'busy label is shown');

    resolveCreate({ id: 'app-1' });
    await tick(); await tick();

    assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared after a successful save');
    assert.equal(btn.disabled, false, 'save re-enabled after settle');
});

test('Save application button clears aria-busy on a refused save', async () => {
    const btn = mountForm();

    document.getElementById('app-form').dispatchEvent(
        new win.Event('submit', { bubbles: true, cancelable: true }),
    );
    await tick();
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'save is busy in flight');

    resolveCreate({ error: { message: 'Name already taken' } });
    await tick(); await tick();

    assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared after a refused save');
    assert.equal(btn.disabled, false, 'save re-enabled so the user can retry');
});

test('Regenerate token button is aria-busy in flight and clears it on settle', async () => {
    const btn = mountTokenPanel();
    await showBotToken('app-1');

    btn.click();
    assert.equal(btn.disabled, true, 'regenerate is disabled in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'regenerate exposes busy state in flight');
    assert.equal(btn.textContent.includes('Regenerating'), true, 'busy label is shown');

    resolveRegenerate({ secret: 'brand-new-token' });
    await tick(); await tick();

    assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared after regeneration settles');
    assert.equal(btn.disabled, false, 'regenerate re-enabled after settle');
});

test('Regenerate token button clears aria-busy on a refused regeneration', async () => {
    const btn = mountTokenPanel();
    await showBotToken('app-1');

    btn.click();
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'regenerate is busy in flight');

    resolveRegenerate({ error: { message: 'denied' } });
    await tick(); await tick();

    assert.equal(btn.getAttribute('aria-busy'), null, 'busy cleared after a refused regeneration');
    assert.equal(btn.disabled, false, 'regenerate re-enabled so the user can retry');
});
