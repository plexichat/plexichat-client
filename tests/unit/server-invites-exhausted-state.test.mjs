// UX regression: an invite at/over its max_uses cap is dead — the backend
// redeem guard rejects it (max_uses = 0 means unlimited) — but the
// server-settings list only flagged revoked / time-expired rows, so an
// exhausted invite read "5/5 uses" + a future (or no) expiry with no state
// badge and full active styling, as if it still worked. Scalar assertions
// only (rendered strings / counts / classes), no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.showElementLoading = win.showElementLoading = () => {};
win.renderSpinner = () => '<span></span>';
win.showToast = globalThis.showToast = () => {};

globalThis.AppState = win.AppState = {
    currentUser: { id: 'u1' },
    currentServer: { id: 's1' },
};

const { loadServerInvites } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

const FUTURE = '2099-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';
const invite = (code, extra = {}) => ({
    code,
    uses: 1,
    max_uses: 5,
    inviter: { username: `user-${code}` },
    expires_at: FUTURE,
    ...extra,
});

function install(invites) {
    globalThis.PlexiAPI = win.PlexiAPI = {
        getServerInvites: async () => invites,
        deleteInvite: async () => ({ success: true }),
    };
    win.confirm = () => true;
    document.body.innerHTML = '<div id="server-invites-list"></div>';
}

const rowsByCode = () => {
    const out = {};
    for (const row of document.querySelectorAll('#server-invites-list .invite-item')) {
        out[row.querySelector('.invite-code')?.textContent.trim()] = row;
    }
    return out;
};
const stateOf = (row) => row.querySelector('.invite-state')?.textContent.trim() ?? '';
const usesOf = (row) => row.querySelector('.invite-uses')?.textContent.trim() ?? '';
const isInactive = (row) => row.classList.contains('is-inactive');

test('invite at its use cap is flagged Exhausted and inactive despite a future expiry', async () => {
    install([invite('x1', { uses: 5, max_uses: 5 })]);
    await loadServerInvites('s1');

    const row = rowsByCode().x1;
    assert.ok(row, 'exhausted row renders');
    assert.equal(usesOf(row), '5/5 uses');
    assert.equal(stateOf(row), 'Exhausted', 'reached cap is visible, not active-looking');
    assert.equal(isInactive(row), true, 'exhausted row gets the inactive styling');
    assert.match(row.querySelector('.invite-expiry')?.textContent ?? '', /^Expires:/);
});

test('invite over its cap (racing redeem) is also Exhausted; no-expiry exhausted too', async () => {
    install([
        invite('x2', { uses: 7, max_uses: 5 }),
        invite('x3', { uses: 5, max_uses: 5, expires_at: null }),
    ]);
    await loadServerInvites('s1');

    const rows = rowsByCode();
    assert.equal(stateOf(rows.x2), 'Exhausted');
    assert.equal(isInactive(rows.x2), true);
    assert.equal(stateOf(rows.x3), 'Exhausted');
    assert.equal(isInactive(rows.x3), true);
});

test('max_uses = 0 is unlimited: high use counts stay active with no badge', async () => {
    install([invite('u1', { uses: 9999, max_uses: 0 })]);
    await loadServerInvites('s1');

    const row = rowsByCode().u1;
    assert.equal(usesOf(row), '9999 uses');
    assert.equal(stateOf(row), '', 'unlimited invite must not be flagged exhausted');
    assert.equal(isInactive(row), false);
});

test('one use below the cap stays active with no badge', async () => {
    install([invite('a1', { uses: 4, max_uses: 5 })]);
    await loadServerInvites('s1');

    const row = rowsByCode().a1;
    assert.equal(usesOf(row), '4/5 uses');
    assert.equal(stateOf(row), '');
    assert.equal(isInactive(row), false);
});

test('expired wins over exhausted when both apply (precedence pinned)', async () => {
    install([invite('b1', { uses: 5, max_uses: 5, expires_at: PAST })]);
    await loadServerInvites('s1');

    const row = rowsByCode().b1;
    assert.equal(stateOf(row), 'Expired');
    assert.equal(isInactive(row), true);
});
