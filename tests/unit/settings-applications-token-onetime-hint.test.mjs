// Usability regression: a bot token is returned by the API exactly once, when
// the bot is first created via the "Token" button (POST /applications/:id/bot).
// The Applications panel masked that freshly issued secret with no indication
// that this was the only chance to copy it — leaving the panel discarded it for
// good. The webhook secret modal warns "you may not be able to retrieve it
// again"; the bot token panel gave no equivalent one-time feedback.
//
// Assertions are scalar/boolean only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};
win.copyToClipboard = () => {};

const SETTINGS_HTML = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const { PlexiAPI } = await import('../../src/js/api.js');
let tokenFor = () => Promise.resolve({ token: 'fresh-bot-token' });
PlexiAPI.getBotToken = (appId) => tokenFor(appId);
PlexiAPI.regenerateBotToken = () => Promise.resolve({ secret: 'regenerated-bot-token' });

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
                <button id="copy-token-btn" type="button"></button>
                <button id="reveal-token-btn" type="button"></button>
                <button id="regenerate-token-btn" type="button"></button>
            </div>
        </section>
        <section id="security-section" class="settings-section"></section>
    `;
    setupApplicationHandlers();
}

test('settings.html ships a one-time hint element in the bot token panel', () => {
    assert.ok(SETTINGS_HTML.includes('id="bot-token-onetime-hint"'), 'one-time hint placeholder present');
});

test('a freshly issued token shows a copy-now one-time warning', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: 'fresh-bot-token' });

    await showBotToken('app-1');

    const hint = document.getElementById('bot-token-onetime-hint');
    assert.ok(!hint.classList.contains('hidden'), 'hint visible after a fresh token');
    assert.ok(hint.textContent.toLowerCase().includes('only once'), 'warns the token is shown only once');
    assert.ok(hint.textContent.toLowerCase().includes('copy'), 'tells the user to copy it now');
});

test('no one-time warning when the token cannot be fetched again', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ error: { code: 400 } });

    await showBotToken('app-1');

    const hint = document.getElementById('bot-token-onetime-hint');
    assert.ok(hint.classList.contains('hidden'), 'hint hidden for an already-existing bot');
});

test('leaving the panel hides the one-time warning (account-switch isolation)', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: 'fresh-bot-token' });
    await showBotToken('app-1');
    assert.ok(!document.getElementById('bot-token-onetime-hint').classList.contains('hidden'), 'hint visible before leaving');

    document.querySelector('.settings-nav a[data-section="security"]')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.ok(document.getElementById('bot-token-onetime-hint').classList.contains('hidden'), 'hint hidden after leaving the panel');
});
