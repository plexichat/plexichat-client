/**
 * UX regression: a failed AutoMod-rules fetch was rendered purely visually as
 * `<div class="error">Failed to load automod rules</div>` -- no alert role, no
 * retry affordance, no focus move. The error must be announced as an alert and
 * expose a reachable Retry action that re-issues the request.
 *
 * Assertions stay scalar/attribute (text, counts, attributes) so this suite
 * never deep-diffs a happy-dom DOM graph.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: win.navigator, configurable: true });
win.showToast = () => {};

globalThis.showElementLoading = (container, message) => {
    container.innerHTML = `<span class="loading">${message}</span>`;
};
globalThis.AppState = { roles: { srv1: [] } };
win.AppState = globalThis.AppState;

const { loadServerAutomod } = await import(
    '../../src/js/modules/servers/parts/server-automod.js'
);

const SERVER = 'srv1';

function rulesList() {
    let el = document.getElementById('automod-rules-list');
    if (!el) {
        el = document.createElement('div');
        el.id = 'automod-rules-list';
        document.body.appendChild(el);
    }
    return el;
}

function reset() {
    document.body.innerHTML = '';
    rulesList();
}

function setApi(request) {
    globalThis.PlexiAPI = { getServerAutomodRules: request };
    win.PlexiAPI = globalThis.PlexiAPI;
}

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('a failed automod-rules fetch renders a retryable alert, not a bare error div', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return { error: { message: 'offline' } }; });

    await loadServerAutomod(SERVER);

    const el = rulesList();
    assert.equal(calls, 1, 'the loader actually attempted the request');
    assert.equal(
        String(el.textContent).includes('Failed to load automod rules'), true,
        `expected an error message, got ${JSON.stringify(String(el.textContent))}`,
    );
    assert.equal(el.querySelector('[role="alert"]') !== null, true, 'error is an alert region');
    const retry = el.querySelector('.automod-rules-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading automod rules');
    assert.equal(retry.getAttribute('type'), 'button');

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a later successful load replaces the alert with the honest empty state', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) return { error: { message: 'offline' } };
        return [];
    });

    await loadServerAutomod(SERVER);
    assert.equal(String(rulesList().textContent).includes('Failed to load automod rules'), true);

    fail = false;
    await loadServerAutomod(SERVER);

    const el = rulesList();
    assert.equal(
        String(el.textContent).includes('No automod rules defined yet'), true,
        'a successful empty response shows the honest empty state',
    );
    assert.equal(String(el.textContent).includes('Failed to load automod rules'), false);
    assert.equal(el.querySelector('[role="alert"]'), null, 'no alert on the honest empty state');
    assert.equal(el.querySelector('.automod-rules-retry'), null, 'no retry on the honest empty state');
});
