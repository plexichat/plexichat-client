/**
 * UX regression: a failed member-list fetch must not be presented as the
 * "No members in this server yet" empty state or as a recovery-less toast.
 * Assertions stay scalar/attribute (text, counts, attributes) so this suite
 * never deep-diffs a happy-dom DOM graph.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';
globalThis.loadAvatarByUserId = () => {};
globalThis.WebSocketManager = { isConnected: () => false, send: () => {} };
window.WebSocketManager = globalThis.WebSocketManager;

const SERVER = 'srv1';
globalThis.AppState = {
    currentServer: { id: SERVER },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};
window.AppState = globalThis.AppState;

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

let toasts = 0;
window.showToast = () => { toasts += 1; };

function list() {
    let el = document.getElementById('members-list');
    if (!el) {
        document.body.innerHTML = `
            <div id="members-sidebar" class="members-sidebar">
                <div class="members-header"><h3>Members</h3></div>
                <div id="members-sidebar-subtitle"></div>
                <div id="members-list"></div>
            </div>
        `;
        el = document.getElementById('members-list');
    }
    return el;
}

function reset() {
    document.body.innerHTML = '';
    list();
    globalThis.AppState.members = {};
    globalThis.AppState.roles = {};
    toasts = 0;
}

function setApi(membersRequest) {
    globalThis.PlexiAPI = {
        getServerMembers: membersRequest,
        getRoles: async () => ({ error: { message: 'no roles' } }),
    };
    window.PlexiAPI = globalThis.PlexiAPI;
}

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('a failed member fetch renders a retryable alert, not an empty roster', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return { error: { message: 'offline' } }; });

    await window.loadMembers(SERVER);

    const el = list();
    assert.equal(calls, 1, 'the loader actually attempted the request');
    assert.equal(
        String(el.textContent).includes('Could not load members'), true,
        `expected an error message, got ${JSON.stringify(String(el.textContent))}`,
    );
    assert.equal(
        String(el.textContent).includes('No members'), false,
        'a failed fetch must never be presented as an empty roster',
    );
    assert.equal(el.querySelector('[role="alert"]') !== null, true, 'error is an alert region');
    const retry = el.querySelector('.member-list-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading members');
    assert.equal(el.getAttribute('aria-busy'), null, 'busy cleared when the request settles');
    assert.equal(toasts >= 1, true, 'the failure is still announced by a toast');

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a later successful load replaces the error with the honest empty state', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) return { error: { message: 'offline' } };
        return [];
    });

    await window.loadMembers(SERVER);
    assert.equal(String(list().textContent).includes('Could not load members'), true);

    fail = false;
    await window.loadMembers(SERVER);

    const el = list();
    assert.equal(
        String(el.textContent).includes('No members'), true,
        'a successful empty response shows the real empty state',
    );
    assert.equal(String(el.textContent).includes('Could not load members'), false);
    assert.equal(el.querySelector('.member-list-retry'), null, 'no retry on an honest empty state');
});
