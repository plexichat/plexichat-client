// Usability regression: the server bot-request list renders every request the
// API returns, and GET /bots/servers/{id}/requests returns reviewed requests
// too (pending / approved / denied) when no status filter is sent. Each row
// unconditionally rendered Approve and Deny buttons, so an already-decided
// request still offered review actions. Clicking one can only fail ("Request
// already approved") or re-submit a settled decision. Only a pending request
// may expose review actions; reviewed rows keep their status pill.
//
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

globalThis.showElementLoading = () => {};
globalThis.confirm = () => false;
window.confirm = globalThis.confirm;
window.showToast = () => {};

globalThis.PlexiAPI = {
    async getApprovedBots() { return []; },
    async getBotRequests() { return []; },
    async getBotDirectory() { return { bots: [] }; },
    async removeApprovedBot() { return {}; },
    async reviewBotRequest() { return {}; },
};

await import('../../src/js/ui/bounded-list.js');
const extras = await import('../../src/js/modules/servers/parts/server-extras.js');

const REQUESTS = [
    { id: 'req-pending', application_id: 'app-1', reason: 'please', status: 'pending' },
    { id: 'req-approved', application_id: 'app-2', reason: 'installed', status: 'approved' },
    { id: 'req-denied', application_id: 'app-3', reason: 'unused', status: 'denied' },
];

function setup() {
    document.body.innerHTML = '<div id="server-bot-requests-list"></div>';
    extras.renderBotRequestsList('srv-1', REQUESTS.map((req) => ({ ...req })));
    return document.getElementById('server-bot-requests-list');
}

function row(list, id) {
    return list.querySelector(`.bot-request-item[data-req-id="${id}"]`);
}

function actionCount(list, id) {
    return row(list, id).querySelectorAll('.approve-request-btn, .deny-request-btn').length;
}

test('only pending bot requests expose Approve/Deny actions', () => {
    const list = setup();

    assert.equal(list.querySelectorAll('.bot-request-item').length, 3, 'every request still renders');
    assert.equal(actionCount(list, 'req-pending'), 2, 'pending request offers both review actions');
    assert.equal(actionCount(list, 'req-approved'), 0, 'approved request offers no review actions');
    assert.equal(actionCount(list, 'req-denied'), 0, 'denied request offers no review actions');
});

test('reviewed requests keep their status pill', () => {
    const list = setup();

    assert.equal(row(list, 'req-pending').querySelector('.request-status').textContent, 'pending');
    assert.equal(row(list, 'req-approved').querySelector('.request-status').textContent, 'approved');
    assert.equal(row(list, 'req-denied').querySelector('.request-status').textContent, 'denied');
});
