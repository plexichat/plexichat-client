// UX regression (aria-pressed/label sync, beyond the password eyes): the
// bot-token Reveal toggle is the remaining secret-reveal control. Its
// click/mask/fetch paths sync aria-pressed + Reveal/Hide (covered by
// settings-applications-token-reveal-state.test.mjs), but the initial state
// was never painted: the shipped settings.html button carried no
// aria-pressed at all, and setupApplicationHandlers() bound handlers
// without syncing, so a fresh/cached page exposed a plain "Reveal" button
// with no pressed state until the first fetch or mask path happened to run.
// The toggle must announce aria-pressed="false" + "Reveal" while masked
// from the moment handlers are set up, and a re-setup while revealed must
// not clobber the live Hide/true state.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import { readFileSync } from 'node:fs';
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

const SECRET = 'bot-secret-INITIALARIA';

const { PlexiAPI } = await import('../../src/js/api.js');
PlexiAPI.getBotToken = () => Promise.resolve({ token: SECRET });

const { showBotToken, setupApplicationHandlers } =
    await import('../../src/js/settings/applications/index.js');

function resetDom() {
    // Deliberately mirrors the pre-fix shipped markup: no aria-pressed.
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
}

test('setup paints aria-pressed=false/Reveal on a markup button that lacks it', () => {
    resetDom();
    const btn = document.getElementById('reveal-token-btn');
    assert.equal(btn.getAttribute('aria-pressed'), null, 'precondition: shipped-style markup has no aria-pressed');

    setupApplicationHandlers();

    assert.equal(btn.getAttribute('aria-pressed'), 'false', 'masked initial state is announced as not pressed');
    assert.equal(btn.textContent, 'Reveal', 'initial label offers to reveal the masked token');
});

test('re-setup while revealed keeps Hide/true instead of clobbering to false', async () => {
    resetDom();
    setupApplicationHandlers();
    await showBotToken('app-1');
    const btn = document.getElementById('reveal-token-btn');
    btn.click();
    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'precondition: revealed');
    assert.equal(btn.textContent, 'Hide');

    setupApplicationHandlers();

    assert.equal(btn.getAttribute('aria-pressed'), 'true', 'sync reflects the live revealed state');
    assert.equal(btn.textContent, 'Hide');
});

test('shipped settings.html reveal button carries aria-pressed=false', () => {
    const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');
    const tag = html.match(/<button[^>]*id="reveal-token-btn"[^>]*>/)?.[0] ?? '';
    assert.ok(tag, 'reveal-token-btn button exists in shipped settings.html');
    assert.match(tag, /aria-pressed="false"/, 'masked-by-default toggle ships its pressed state');
});
