// UX regression: the bot-token Reveal button toggled the secret's visibility
// but its own label/state never changed — it read "Reveal" (with no
// aria-pressed) while the token was on screen, and mask paths (app switch,
// panel hide, regenerate) reset the display without any cue that the toggle
// had flipped back. A user who revealed the token could not tell from the
// control whether a click would hide or re-show it, and assistive tech got
// no pressed state. The button must read Reveal/aria-pressed=false while
// masked and Hide/aria-pressed=true while revealed, on every path.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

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
win.showToast = () => {};
win.copyToClipboard = () => {};

const MASK = '••••••••••••••••';
const SECRET = 'bot-secret-REVEALSTATE';

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getBotToken = () => Promise.resolve({ token: SECRET });
PlexiAPI.regenerateBotToken = () => Promise.resolve({ secret: 'bot-secret-REGENERATED' });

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
                <p id="bot-token-onetime-hint" class="form-help hidden"></p>
                <button id="copy-token-btn" type="button">Copy</button>
                <button id="reveal-token-btn" type="button">Reveal</button>
                <button id="regenerate-token-btn" type="button">Regenerate</button>
            </div>
        </section>
        <section id="security-section" class="settings-section"></section>
    `;
    setupApplicationHandlers();
}

const flush = () => new Promise((r) => setImmediate(r));

function revealBtn() {
    return document.getElementById('reveal-token-btn');
}

test('a freshly fetched (masked) token leaves the toggle at Reveal/false', async () => {
    resetDom();
    await showBotToken('app-1');
    assert.equal(revealBtn().textContent, 'Reveal');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'false');
});

test('revealing flips the toggle to Hide/true and masking flips it back', async () => {
    resetDom();
    await showBotToken('app-1');
    const display = document.getElementById('bot-token-value');

    revealBtn().click();
    assert.equal(display.textContent, SECRET, 'secret visible after reveal');
    assert.equal(revealBtn().textContent, 'Hide', 'toggle offers to hide while revealed');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'true');

    revealBtn().click();
    assert.equal(display.textContent, MASK, 'masked again');
    assert.equal(revealBtn().textContent, 'Reveal');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'false');
});

test('clearing the token while revealed resets the toggle', async () => {
    resetDom();
    await showBotToken('app-1');
    revealBtn().click();
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'true');

    clearBotToken();
    assert.equal(document.getElementById('bot-token-value').textContent, MASK);
    assert.equal(revealBtn().textContent, 'Reveal', 'toggle no longer claims the secret is visible');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'false');
});

test('hiding the panel while revealed resets the toggle', async () => {
    resetDom();
    await showBotToken('app-1');
    revealBtn().click();
    assert.equal(revealBtn().textContent, 'Hide');

    hideBotTokenPanel();
    assert.equal(revealBtn().textContent, 'Reveal');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'false');
});

test('regenerating while revealed re-masks and resets the toggle', async () => {
    resetDom();
    await showBotToken('app-1');
    revealBtn().click();
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'true');

    document.getElementById('regenerate-token-btn').click();
    await flush();

    assert.equal(document.getElementById('bot-token-value').textContent, MASK, 'regenerated secret starts masked');
    assert.equal(revealBtn().textContent, 'Reveal');
    assert.equal(revealBtn().getAttribute('aria-pressed'), 'false');
});
