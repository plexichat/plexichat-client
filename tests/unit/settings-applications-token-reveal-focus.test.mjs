// Audit follow-up to the auth password toggles (login.js, register.js and
// both reset-password-page.js copies already flip type/icons/label, guard
// their targets and explicitly restore focus to the toggle at HEAD): the
// remaining secret-visibility toggle is the bot-token Reveal button in
// settings/applications. Its handler flipped `tokenRevealed` BEFORE
// dereferencing #bot-token-value and never restored focus. With the display
// absent the click threw after the internal flip, so the toggle's
// label/aria-pressed desynced from the state and the next click (display
// restored) masked instead of revealing; and keyboard focus was never
// explicitly kept on the toggle across the flip, unlike the auth toggles.
// Happy-dom preserves focus across a click on its own, so the focus
// assertion also counts explicit revealBtn.focus() calls by the handler.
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
const SECRET = 'bot-secret-REVEALFOCUS';

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getBotToken = () => Promise.resolve({ token: SECRET });
PlexiAPI.regenerateBotToken = () => Promise.resolve({ secret: 'bot-secret-REGENERATED' });

const {
    showBotToken,
    setupApplicationHandlers,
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

function revealBtn() {
    return document.getElementById('reveal-token-btn');
}

function countFocusCalls(btn) {
    let calls = 0;
    const origFocus = btn.focus.bind(btn);
    btn.focus = () => { calls += 1; origFocus(); };
    return () => calls;
}

test('bot-token reveal toggle keeps focus and syncs state across the flip', async () => {
    resetDom();
    await showBotToken('app-1');
    const btn = revealBtn();
    const display = document.getElementById('bot-token-value');
    const focusCalls = countFocusCalls(btn);

    btn.focus();
    assert.equal(document.activeElement === btn, true, 'precondition: toggle has focus');
    const before = focusCalls();

    btn.click();
    assert.equal(display.textContent, SECRET, 'click reveals the token');
    assert.equal(btn.textContent, 'Hide', 'label flips to Hide');
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    assert.equal(focusCalls() - before, 1, 'handler explicitly restores focus to the toggle');
    assert.equal(document.activeElement === btn, true, 'toggle keeps focus');

    btn.click();
    assert.equal(display.textContent, MASK, 'second click masks again');
    assert.equal(btn.textContent, 'Reveal', 'label flips back to Reveal');
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    assert.equal(focusCalls() - before, 2, 'focus restored again on the way back');
    assert.equal(document.activeElement === btn, true, 'focus survives the round trip');
});

test('bot-token reveal toggle ignores a missing display without desyncing', async () => {
    resetDom();
    await showBotToken('app-1');
    const btn = revealBtn();
    const focusCalls = countFocusCalls(btn);

    const display = document.getElementById('bot-token-value');
    display.remove();

    btn.click();
    assert.equal(btn.textContent, 'Reveal', 'missing display must not flip the label');
    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'missing display must not flip pressed state');
    assert.equal(focusCalls(), 0, 'missing display must not steal focus');

    // Restore the display: the next click must reveal (internal state was
    // not flipped by the missing-display click).
    const restored = document.createElement('span');
    restored.id = 'bot-token-value';
    btn.parentNode.appendChild(restored);
    btn.click();
    assert.equal(restored.textContent, SECRET, 'click after restoring the display reveals');
    assert.equal(btn.textContent, 'Hide');
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
    assert.equal(focusCalls(), 1, 'focus restored on the reveal');
});
