// Usability regression: the server-settings invite list showed only uses and
// creator, so an expired or revoked invite looked active; delete/revoke fired
// with no confirm() and failed with a generic toast. Assertions are scalar
// (rendered strings, counts, toasts) -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.showElementLoading = win.showElementLoading = () => {};
win.renderSpinner = () => '<span></span>';

const toasts = [];
win.showToast = globalThis.showToast = (message, type) => {
    toasts.push({ message, type });
};
globalThis.AppState = win.AppState = {
    currentUser: { id: 'u1' },
    currentServer: { id: 's1' },
};

const { loadServerInvites } = await import(
    '../../src/js/modules/servers/parts/server-settings-data.js'
);

const FUTURE = '2099-01-01T00:00:00Z';
const PAST = '2000-01-01T00:00:00Z';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 10); });
const invite = (code, extra = {}) => ({
    code,
    uses: 1,
    max_uses: 5,
    inviter: { username: `user-${code}` },
    expires_at: FUTURE,
    ...extra,
});

function install(invites, { deleteResult = { success: true }, confirmAnswer = true } = {}) {
    let deleteCalls = 0;
    globalThis.PlexiAPI = win.PlexiAPI = {
        getServerInvites: async () => invites,
        deleteInvite: async () => { deleteCalls += 1; return deleteResult; },
    };
    win.confirm = () => confirmAnswer;
    document.body.innerHTML = '<div id="server-invites-list"></div>';
    toasts.length = 0;
    return { get deleteCalls() { return deleteCalls; } };
}

const rows = () => [...document.querySelectorAll('#server-invites-list .invite-item')];
const texts = (selector) =>
    [...document.querySelectorAll(selector)].map((el) => el.textContent.trim());

test('invite rows show expiry and surface revoked / expired state', async () => {
    install([
        invite('a1'),
        invite('r1', { revoked: true }),
        invite('e1', { expires_at: PAST }),
        invite('n1', { expires_at: null }),
    ]);

    await loadServerInvites('s1');

    assert.equal(rows().length, 4);
    const expiry = texts('#server-invites-list .invite-expiry');
    assert.equal(expiry.length, 4, 'every row has an expiry label');
    assert.match(expiry[0], /^Expires:/);
    assert.equal(expiry[3], 'No expiry');
    const states = texts('#server-invites-list .invite-state');
    assert.ok(states.includes('Revoked'), 'revoked flag is visible');
    assert.ok(states.includes('Expired'), 'past expiry is visible');
});

test('cancelling the confirm leaves the invite untouched and makes no delete call', async () => {
    const api = install([invite('a1')], { confirmAnswer: false });

    await loadServerInvites('s1');
    rows()[0].querySelector('.delete-invite-btn').click();
    await tick();

    assert.equal(api.deleteCalls, 0);
    assert.equal(rows().length, 1, 'no destructive action happened');
});

test('a confirmed revoke removes the row immediately and reports success', async () => {
    const api = install([invite('a1'), invite('a2')], { confirmAnswer: true });

    await loadServerInvites('s1');
    rows()[0].querySelector('.delete-invite-btn').click();
    await tick();

    assert.equal(api.deleteCalls, 1);
    assert.equal(rows().length, 1, 'revoked row is gone immediately');
    assert.equal(toasts.at(-1)?.type, 'success');
    assert.match(toasts.at(-1)?.message ?? '', /revoked/i);
});

test('a failed revoke keeps the row and surfaces the server reason', async () => {
    const api = install([invite('a1')], {
        confirmAnswer: true,
        deleteResult: { error: { code: 403, message: 'not the invite owner' } },
    });

    await loadServerInvites('s1');
    rows()[0].querySelector('.delete-invite-btn').click();
    await tick();

    assert.equal(api.deleteCalls, 1);
    assert.equal(rows().length, 1, 'a refused revoke keeps the invite');
    assert.equal(toasts.at(-1)?.type, 'error');
    assert.match(toasts.at(-1)?.message ?? '', /not the invite owner/);
});
