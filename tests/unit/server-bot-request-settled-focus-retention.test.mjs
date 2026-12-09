// Regression: approving/denying a bot request does not remove its row.
// GET /bots/servers/{id}/requests returns reviewed requests too, and only
// pending rows expose Approve/Deny (see
// server-bot-request-review-actions-pending-only.test.mjs), so the reviewed
// row stays at the clicked slot with no action button. refocusBotAction only
// inspected the row at that slot, found no button, and dumped focus on the
// list container -- even when further pending rows (with live actions) sat
// below. Focus must move to the next row that still has the clicked action,
// scanning forward then backward, and only fall back to the container when
// no actionable row remains. Scalar/boolean assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

globalThis.showElementLoading = () => {};
globalThis.confirm = () => true;
window.confirm = globalThis.confirm;
window.showToast = () => {};
globalThis.showToast = window.showToast;

const state = { currentServer: { id: 'srv-1' }, currentUser: { id: 'acct-1' } };
globalThis.AppState = state;
window.AppState = state;

let requests = [];
globalThis.PlexiAPI = {
    getApprovedBots: async () => [],
    getBotRequests: async () => requests.map((r) => ({ ...r })),
    getBotDirectory: async () => ({ bots: [] }),
    removeApprovedBot: async () => ({}),
    // Real API keeps the reviewed row (now approved/denied) in the list.
    reviewBotRequest: async (serverId, reqId, approved) => {
        requests = requests.map((r) => (String(r.id) === String(reqId)
            ? { ...r, status: approved ? 'approved' : 'denied' }
            : r));
        return {};
    },
};
window.PlexiAPI = globalThis.PlexiAPI;

const extras = await import('../../src/js/modules/servers/parts/server-extras.js');

const settle = () => new Promise((r) => setImmediate(r));

function setup() {
    document.body.innerHTML = '<div id="server-bots-list"></div>' +
        '<div id="server-bot-requests-list"></div>';
    requests = [
        { id: 'req-1', application_id: 'app-1', reason: 'r1', status: 'pending' },
        { id: 'req-2', application_id: 'app-2', reason: 'r2', status: 'pending' },
    ];
}

test('approving keeps the settled row but moves focus to the next pending action', async () => {
    setup();
    await extras.loadServerBots('srv-1');

    const first = document.querySelector('#server-bot-requests-list .approve-request-btn');
    first.focus();
    assert.equal(document.activeElement === first, true, 'first approve button focused before approval');

    first.click();
    await settle();
    await settle();
    await settle();

    const rows = document.querySelectorAll('#server-bot-requests-list .bot-request-item');
    assert.equal(rows.length, 2, 'the reviewed row remains in the list');
    assert.equal(rows[0].querySelector('.request-status').textContent, 'approved',
        'first row is now the settled approved row');
    assert.equal(rows[0].querySelector('.approve-request-btn') === null, true,
        'settled row exposes no approve action');

    const remaining = document.querySelectorAll('#server-bot-requests-list .approve-request-btn');
    assert.equal(remaining.length, 1, 'one pending approve action remains');
    assert.equal(document.activeElement === remaining[0], true,
        'focus moved to the next pending approve button, not the list container');
});

test('denying the last pending request falls back to the list container', async () => {
    setup();
    requests = [
        { id: 'req-1', application_id: 'app-1', reason: 'r1', status: 'pending' },
    ];
    await extras.loadServerBots('srv-1');

    const deny = document.querySelector('#server-bot-requests-list .deny-request-btn');
    deny.focus();
    assert.equal(document.activeElement === deny, true, 'deny button focused before denial');

    deny.click();
    await settle();
    await settle();
    await settle();

    const list = document.getElementById('server-bot-requests-list');
    assert.equal(list.querySelectorAll('.deny-request-btn').length, 0,
        'no deny actions remain after the only pending request is denied');
    assert.equal(document.activeElement === list, true,
        'focus falls back to the list container when no actionable row remains');
});
