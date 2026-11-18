// Regression: the bot token used to be kept in `bot-token-value.dataset.token`.
// The visible value was masked, but the raw secret stayed readable in the DOM
// attribute indefinitely — including after the panel was hidden or after
// switching to another application — and opening another app's token did not
// clear the previous one while the new fetch was in flight. The secret must
// live in module state, be masked by default, and be cleared on mask, panel
// hide, app switch and before every new fetch.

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

// applications/index.js imports PlexiAPI as a module binding, so patch the
// shared object rather than a window/global stub.
const { PlexiAPI } = await import('../../src/js/api.js');
let tokenFor = () => Promise.resolve({ token: SECRET_A });
PlexiAPI.getBotToken = (appId) => tokenFor(appId);

const {
    showBotToken,
    setupApplicationHandlers,
    clearBotToken,
    hideBotTokenPanel,
} = await import('../../src/js/settings/applications/index.js');

function resetDom() {
    document.body.innerHTML = `
        <nav class="settings-nav">
            <a href="#applications" data-section="applications">Applications</a>
            <a href="#security" data-section="security">Security</a>
        </nav>
        <section id="applications-section" class="settings-section active">
            <div id="app-token-container" class="hidden">
                <span id="bot-token-value"></span>
                <button id="copy-token-btn" type="button"></button>
                <button id="reveal-token-btn" type="button"></button>
                <button id="regenerate-token-btn" type="button"></button>
            </div>
        </section>
        <section id="security-section" class="settings-section"></section>
    `;
    copiedToken = null;
    // Button listeners are bound to the elements above; the document-level
    // panel-cleanup listener is bound once (guarded inside the module).
    setupApplicationHandlers();
}

test('fetched token is masked, never written to a DOM attribute, and still copyable', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: SECRET_A });

    await showBotToken('app-1');

    const display = document.getElementById('bot-token-value');
    assert.equal(display.dataset.token, undefined, 'no dataset.token attribute');
    assert.equal(display.dataset.revealed, undefined, 'no reveal-state attribute');
    assert.equal(display.textContent, MASK, 'display is masked');
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'raw secret absent from DOM');

    document.getElementById('copy-token-btn').click();
    assert.equal(copiedToken, SECRET_A, 'copy still works from module state');
});

test('reveal/mask toggling keeps the secret out of DOM attributes', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: SECRET_A });

    await showBotToken('app-1');

    const display = document.getElementById('bot-token-value');
    document.getElementById('reveal-token-btn').click();
    assert.equal(display.textContent, SECRET_A, 'reveal temporarily shows the secret');
    assert.equal(display.dataset.token, undefined, 'reveal never writes a dataset.token');

    document.getElementById('reveal-token-btn').click();
    assert.equal(display.textContent, MASK, 'display is masked again');
    assert.equal(display.dataset.token, undefined);
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'raw secret absent from DOM after masking');
});

test('hiding the panel clears the secret even when it was revealed', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: SECRET_A });

    await showBotToken('app-1');
    document.getElementById('reveal-token-btn').click();
    assert.ok(document.body.innerHTML.includes(SECRET_A), 'secret is visible before hide');

    // Simulate the user navigating away from the Applications section, which
    // hides the token panel.
    document.querySelector('.settings-nav a[data-section="security"]')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));

    const display = document.getElementById('bot-token-value');
    const container = document.getElementById('app-token-container');
    assert.ok(container.classList.contains('hidden'), 'panel was hidden');
    assert.equal(display.dataset.token, undefined);
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'raw secret absent from DOM after panel hide');

    copiedToken = null;
    document.getElementById('copy-token-btn').click();
    assert.equal(copiedToken, null, 'copy no longer exposes the cleared secret');
});

test('hideBotTokenPanel clears the secret directly', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: SECRET_A });

    await showBotToken('app-1');
    hideBotTokenPanel();

    const display = document.getElementById('bot-token-value');
    assert.equal(display.dataset.token, undefined);
    assert.ok(!document.body.innerHTML.includes(SECRET_A));
    assert.ok(document.getElementById('app-token-container').classList.contains('hidden'));
});

test('switching apps clears the previous secret before the new fetch resolves', async () => {
    resetDom();
    tokenFor = () => Promise.resolve({ token: SECRET_A });
    await showBotToken('app-1');

    let resolveSecond;
    tokenFor = () => new Promise((resolve) => { resolveSecond = resolve; });
    const pending = showBotToken('app-2');

    const display = document.getElementById('bot-token-value');
    assert.equal(display.dataset.token, undefined);
    assert.ok(!document.body.innerHTML.includes(SECRET_A), 'previous secret cleared while the new fetch is in flight');

    resolveSecond({ token: SECRET_B });
    await pending;

    assert.equal(display.dataset.token, undefined);
    assert.equal(display.textContent, MASK);
    assert.ok(!document.body.innerHTML.includes(SECRET_A));
    assert.ok(!document.body.innerHTML.includes(SECRET_B), 'new secret is masked too, not in the DOM');
});

test('clearBotToken scrubs a legacy dataset.token attribute', () => {
    resetDom();
    const display = document.getElementById('bot-token-value');
    display.dataset.token = SECRET_A;

    clearBotToken();

    assert.equal(display.dataset.token, undefined, 'legacy secret attribute removed');
    assert.ok(!document.body.innerHTML.includes(SECRET_A));
});
