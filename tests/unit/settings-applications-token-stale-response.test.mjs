// Regression: showBotToken() had no request sequencing. Two overlapping Token
// clicks resolved in network order, so a slow response for the previously
// selected application could repopulate the token panel after the user
// switched apps (or left the Applications section): the masked display, the
// in-memory secret and the one-time hint would describe app A while tokenAppId
// still pointed at app B, and Copy/Regenerate then acted on different apps.
// Every token fetch/clear takes a ticket; only the current ticket may paint.
//
// Scalar/boolean assertions only; no happy-dom DOM deep-diff.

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
let copiedToken = null;
win.copyToClipboard = (token) => { copiedToken = token; };

const MASK = '••••••••••••••••';
const SECRET_A = 'bot-secret-AAAAAAAAAAAA';
const SECRET_B = 'bot-secret-BBBBBBBBBBBB';

const { PlexiAPI } = await import('../../src/js/api.js');
const pending = new Map();
PlexiAPI.getBotToken = (appId) => new Promise((resolve) => {
    pending.set(String(appId), resolve);
});
const regenerations = [];
PlexiAPI.regenerateBotToken = (appId) => new Promise((resolve) => {
    regenerations.push({ appId: String(appId), resolve });
});

const { showBotToken, setupApplicationHandlers, hideBotTokenPanel } =
    await import('../../src/js/settings/applications/index.js');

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
    pending.clear();
    regenerations.length = 0;
    copiedToken = null;
    setupApplicationHandlers();
}

function resolveToken(appId, result) {
    const resolve = pending.get(String(appId));
    assert.ok(resolve, `a token fetch for ${appId} is in flight`);
    resolve(result);
}

test('a slow token response for a previous app cannot overwrite the current one', async () => {
    resetDom();
    const first = showBotToken('app-1');
    const second = showBotToken('app-2');

    resolveToken('app-2', { token: SECRET_B });
    await second;
    // app-1's request settles last, after the user already moved to app-2.
    resolveToken('app-1', { token: SECRET_A });
    await first;

    const display = document.getElementById('bot-token-value');
    assert.equal(display.textContent, MASK, 'panel stays masked');
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'stale secret never reaches the DOM');

    document.getElementById('reveal-token-btn').click();
    assert.equal(display.textContent, SECRET_B, 'reveal exposes the latest application secret');
});

test('a stale failed token response cannot replace the current app display', async () => {
    resetDom();
    const first = showBotToken('app-1');
    const second = showBotToken('app-2');

    resolveToken('app-2', { token: SECRET_B });
    await second;
    resolveToken('app-1', { error: { code: 500, message: 'boom' } });
    await first;

    const display = document.getElementById('bot-token-value');
    assert.equal(display.textContent, MASK, 'stale failure does not paint over the current token');
    assert.equal(display.getAttribute('role'), null, 'no stale alert semantics');
});

test('a token response that lands after the panel was hidden is discarded', async () => {
    resetDom();
    const loading = showBotToken('app-1');

    hideBotTokenPanel();
    resolveToken('app-1', { token: SECRET_A });
    await loading;

    const display = document.getElementById('bot-token-value');
    assert.equal(display.textContent, MASK, 'hidden panel keeps the masked placeholder');
    assert.equal(
        document.getElementById('bot-token-onetime-hint').classList.contains('hidden'),
        true,
        'one-time hint stays hidden',
    );
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'late secret never reaches the DOM');

    copiedToken = null;
    document.getElementById('copy-token-btn').click();
    assert.equal(copiedToken, null, 'there is no secret left to copy');
});

test('a regeneration that settles after switching apps cannot paint into the new panel', async () => {
    resetDom();
    globalThis.confirm = () => true;
    win.confirm = globalThis.confirm;

    const openA = showBotToken('app-1');
    resolveToken('app-1', { token: SECRET_A });
    await openA;

    document.getElementById('regenerate-token-btn').click();
    assert.equal(regenerations.length, 1, 'regeneration started');
    assert.equal(regenerations[0].appId, 'app-1', 'regeneration targets the open app');

    // The user switches to another application while regeneration is in
    // flight, so the new secret for app-1 must not become app-2's display.
    const openB = showBotToken('app-2');
    resolveToken('app-2', { token: SECRET_B });
    await openB;

    regenerations[0].resolve({ secret: 'regenerated-secret-A' });
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    const display = document.getElementById('bot-token-value');
    document.getElementById('reveal-token-btn').click();
    assert.equal(display.textContent, SECRET_B, 'late regeneration does not replace the current secret');
});
