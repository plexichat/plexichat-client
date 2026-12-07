// Usability regression: regenerating a bot token is an async server round-trip,
// but the Applications "Regenerate" button gave no in-progress feedback and was
// never guarded against repeat clicks. A slow network (or an impatient
// double-click) issued duplicate regenerations — silently invalidating a token
// the user may already have copied — with zero visual acknowledgement until
// the request settled. The neighbouring "Save" button and the invite-delete
// button already disable + show a spinner while in flight; the token-regenerate
// button did not. Scalar/boolean assertions only (no happy-dom DOM deep-diff).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.confirm = () => true;
win.confirm = globalThis.confirm;

win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
const toasts = [];
win.showToast = (message, type) => toasts.push({ message, type });
win.copyToClipboard = () => {};

const { PlexiAPI } = await import('../../src/js/api.js');
let resolveRegenerate;
PlexiAPI.getBotToken = () => Promise.resolve({ token: 'existing-token' });
PlexiAPI.regenerateBotToken = () => new Promise((res) => { resolveRegenerate = res; });

const { showBotToken, setupApplicationHandlers } = await import('../../src/js/settings/applications/index.js');

function resetDom() {
    document.body.innerHTML = `
        <nav class="settings-nav">
            <a href="#applications" data-section="applications">Applications</a>
            <a href="#security" data-section="security">Security</a>
        </nav>
        <section id="applications-section" class="settings-section active">
            <div id="app-token-container" class="hidden">
                <span id="bot-token-value"></span>
                <p id="bot-token-onetime-hint" class="form-help hidden"></p>
                <button id="copy-token-btn" type="button">Copy</button>
                <button id="reveal-token-btn" type="button">Reveal</button>
                <button id="regenerate-token-btn" type="button">Regenerate</button>
            </div>
        </section>
    `;
    setupApplicationHandlers();
}

const flush = () => new Promise((r) => setImmediate(r));

test('regenerate token shows an in-progress state and restores after settling', async () => {
    resetDom();
    await showBotToken('app-1');
    const btn = document.getElementById('regenerate-token-btn');
    toasts.length = 0;

    btn.click();

    assert.equal(btn.disabled, true, 'button is disabled while regeneration is in flight');
    assert.equal(btn.textContent.includes('Regenerating'), true, 'button shows a Regenerating label');

    resolveRegenerate({ secret: 'brand-new-token' });
    await flush();

    assert.equal(btn.disabled, false, 'button is re-enabled once the request settles');
    assert.equal(btn.textContent.includes('Regenerate'), true, 'original label is restored');
});
