// UX regression: a failed thread-message load was a dead end. Both failure
// branches of refreshThreadMessages() (the resolved {error} result and the
// thrown-error catch) in src/js/features/thread.js painted only the error
// copy, so retrying a transient failure meant closing the drawer — dropping
// composer focus/context — and reopening the thread. Both branches now
// render a labelled Retry button that re-runs the refresh in place; focus
// lands on the fresh Retry control after a repeated failure and back on the
// reply composer after a successful retry.
//
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});
globalThis.requestAnimationFrame = (cb) => cb();

globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

globalThis.AppState = {
    currentChannel: { id: 'chan-retry' },
    currentUser: { id: 'user-retry' },
    currentServer: null,
    channels: {},
    threads: {},
};
window.AppState = globalThis.AppState;

// 'error-object': PlexiAPI resolves {error}; 'throw': the request rejects;
// 'ok': messages load. Switched per phase below.
let mode = 'error-object';
let calls = 0;
globalThis.PlexiAPI = {
    getThread: async () => ({ name: 'Retry thread' }),
    getThreadMessages: async () => {
        calls += 1;
        if (mode === 'error-object') return { error: { message: 'boom <b>503</b>' } };
        if (mode === 'throw') throw new Error('offline <i>503</i>');
        return { messages: [{ author_username: 'alice', content: 'loaded after retry', created_at: 1718452800000 }] };
    },
    sendThreadMessage: async () => ({ id: 'm-retry' }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { openThread } = await import('../../src/js/features/thread.js');
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const flush = async () => { for (let i = 0; i < 6; i += 1) await tick(); };

function retryButton() {
    return document.querySelector('.thread-messages-retry');
}

function assertRetryButton(btn, phase) {
    assert.ok(btn, `${phase}: a Retry control is rendered`);
    assert.equal(btn.tagName, 'BUTTON', `${phase}: Retry is a real button`);
    assert.equal(btn.getAttribute('type'), 'button', `${phase}: Retry cannot submit a form`);
    assert.match(btn.className, /\bbtn\b/, `${phase}: Retry uses the shared button styling`);
    assert.match(btn.className, /\bbtn-secondary\b/, `${phase}: Retry uses the secondary button styling`);
    assert.equal(btn.getAttribute('aria-label'), 'Retry loading thread messages', `${phase}: Retry is named for assistive tech`);
    assert.equal(btn.textContent.trim(), 'Retry', `${phase}: Retry label is visible`);
}

test('both failure templates carry the Retry control with escaped error copy', () => {
    const js = readFileSync(new URL('../../src/js/features/thread.js', import.meta.url), 'utf8');
    const errorLines = js.split('\n').filter((l) => l.includes('Failed to load:'));
    assert.equal(errorLines.length, 2, 'exactly the two known failure branches render the error copy');
    for (const line of errorLines) {
        assert.match(line, /thread-messages-retry/, 'each failure branch renders the Retry control');
        assert.match(line, /aria-label="Retry loading thread messages"/, 'each Retry control is labelled');
    }
    assert.match(js, /escapeHtml\(res\.error\.message\)/, 'resolved-error copy stays escaped');
    assert.match(js, /escapeHtml\(e\.message\)/, 'thrown-error copy stays escaped');
});

test('resolved-error branch: Retry reloads in place and refocuses the composer', async () => {
    mode = 'error-object';
    calls = 0;
    await openThread('t-retry');
    const container = document.getElementById('thread-messages');
    const drawer = document.getElementById('thread-drawer');
    assert.ok(container && drawer, 'thread drawer and messages container rendered');
    assert.equal(calls, 1, 'initial load attempted once');

    const errorBox = container.querySelector('.thread-load-error');
    assert.ok(errorBox, 'failure is painted as the load-error state');
    assert.equal(container.querySelector('.thread-load-error b'), null, 'error markup from the server is escaped, not live');
    assert.match(errorBox.textContent, /boom <b>503<\/b>/, 'the explanation is still shown');
    const btn = retryButton();
    assertRetryButton(btn, 'resolved-error branch');

    mode = 'ok';
    btn.click();
    await flush();

    assert.equal(calls, 2, 'Retry re-ran the message load exactly once');
    assert.equal(retryButton(), null, 'Retry control is gone after a successful load');
    assert.match(container.textContent, /loaded after retry/, 'messages render after the retry');
    assert.ok(
        document.activeElement === drawer.querySelector('#thread-input'),
        'focus returns to the reply composer after a successful retry',
    );
});

test('thrown-error branch: repeated failure refocuses the fresh Retry, then succeeds', async () => {
    mode = 'throw';
    calls = 0;
    await openThread('t-retry');
    const container = document.getElementById('thread-messages');
    assert.equal(calls, 1, 'initial load attempted once');
    assert.ok(container.querySelector('.thread-load-error'), 'thrown failure uses the load-error state');
    assert.equal(container.querySelector('.thread-load-error i'), null, 'thrown error markup is escaped, not live');
    assert.match(container.querySelector('.thread-load-error').textContent, /offline <i>503<\/i>/, 'the explanation is still shown');
    const firstBtn = retryButton();
    assertRetryButton(firstBtn, 'thrown-error branch');

    // Retry while still failing: a fresh Retry control replaces the clicked
    // one and takes focus, instead of focus dropping to <body>.
    firstBtn.click();
    await flush();
    assert.equal(calls, 2, 'Retry re-ran the message load exactly once');
    const secondBtn = retryButton();
    assertRetryButton(secondBtn, 'after a repeated failure');
    assert.notEqual(secondBtn, firstBtn, 'a fresh Retry control is rendered for the new failure');
    assert.ok(document.activeElement === secondBtn, 'focus moves to the fresh Retry control');

    mode = 'ok';
    secondBtn.click();
    await flush();
    assert.equal(calls, 3, 'second Retry re-ran the message load exactly once');
    assert.equal(retryButton(), null, 'Retry control is gone after a successful load');
    assert.match(container.textContent, /loaded after retry/, 'messages render after the retry');
});
