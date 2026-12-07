// Usability regression: the server-settings sticker delete, bot remove and bot
// request approve/deny controls all fired async network requests but were plain
// fire-and-forget buttons. A rapid double-click could delete/revoke/review the
// same item twice with no visible acknowledgement. Each control must now fence
// repeat clicks while its request is in flight and expose a busy state.
// Scalar/boolean assertions only -- no happy-dom DOM deep-diff.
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

globalThis.AppState = { currentServer: { id: 'srv-1' }, currentUser: { id: 'acct-1' } };
window.AppState = globalThis.AppState;

const BOTS = [
    { application_id: 'app-1', app_name: 'Bot One', status: 'active' },
    { application_id: 'app-2', app_name: 'Bot Two', status: 'active' },
];
const REQUESTS = [
    { id: 'req-1', application_id: 'app-3', reason: 'r', status: 'pending' },
];
const STICKERS = [
    { pack_type: 'server', stickers: [{ id: 'st-1', name: 'Sticker', url: 'https://media.example/s.png' }] },
];

let bots = BOTS.map((b) => ({ ...b }));
let requests = REQUESTS.map((r) => ({ ...r }));
let removeGate = Promise.resolve({});
let reviewGate = Promise.resolve({});
let deleteGate = Promise.resolve({});
let removeCalls = 0;
let reviewCalls = 0;
let deleteCalls = 0;

globalThis.PlexiAPI = {
    getApprovedBots: async () => bots.map((b) => ({ ...b })),
    getBotRequests: async () => requests.map((r) => ({ ...r })),
    getServerStickers: async () => STICKERS.map((p) => ({ ...p, stickers: p.stickers.map((s) => ({ ...s })) })),
    removeApprovedBot: () => { removeCalls++; return removeGate; },
    reviewBotRequest: () => { reviewCalls++; return reviewGate; },
    deleteSticker: () => { deleteCalls++; return deleteGate; },
};
window.PlexiAPI = globalThis.PlexiAPI;

const extras = await import('../../src/js/modules/servers/parts/server-extras.js');
const settle = () => new Promise((r) => setImmediate(r));
const never = () => new Promise(() => {});

function setupBots() {
    document.body.innerHTML = '<div id="server-bots-list"></div>' +
        '<div id="server-bot-requests-list"></div>';
    bots = BOTS.map((b) => ({ ...b }));
    requests = REQUESTS.map((r) => ({ ...r }));
}

test('double-clicking Remove Bot issues a single request and shows a busy state', async () => {
    setupBots();
    removeCalls = 0;
    removeGate = never();
    await extras.loadServerBots('srv-1');
    const btn = document.querySelector('#server-bots-list .remove-bot-btn');
    assert.ok(btn, 'remove button renders');
    btn.click();
    btn.click();
    assert.equal(removeCalls, 1, 'a second click while a removal is in flight must not repeat it');
    assert.equal(btn.disabled, true, 'button is disabled in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'busy state is exposed in flight');
});

test('a refused bot removal clears the busy state so the control stays usable', async () => {
    setupBots();
    removeCalls = 0;
    let resolve;
    removeGate = new Promise((r) => { resolve = r; });
    await extras.loadServerBots('srv-1');
    const btn = document.querySelector('#server-bots-list .remove-bot-btn');
    btn.click();
    resolve({ error: { message: 'nope' } });
    await settle();
    assert.equal(btn.disabled, false, 'button is re-enabled after a refused removal');
    assert.equal(btn.getAttribute('aria-busy'), null, 'busy state is cleared after a refused removal');
});

test('double-clicking Approve or Deny issues a single request and shows a busy state', async () => {
    setupBots();
    reviewCalls = 0;
    reviewGate = never();
    await extras.loadServerBots('srv-1');
    const approve = document.querySelector('#server-bot-requests-list .approve-request-btn');
    const deny = document.querySelector('#server-bot-requests-list .deny-request-btn');
    assert.ok(approve && deny, 'approve and deny buttons render');
    approve.click();
    approve.click();
    deny.click();
    deny.click();
    assert.equal(reviewCalls, 2, 'one approve and one deny, with no repeats while in flight');
    assert.equal(approve.disabled, true, 'approve is disabled while in flight');
    assert.equal(approve.getAttribute('aria-busy'), 'true', 'approve exposes busy state');
    assert.equal(deny.disabled, true, 'deny is disabled while in flight');
    assert.equal(deny.getAttribute('aria-busy'), 'true', 'deny exposes busy state');
});

test('double-clicking Delete Sticker issues a single request and shows a busy state', async () => {
    document.body.innerHTML = '<div id="server-sticker-list"></div>';
    deleteCalls = 0;
    deleteGate = never();
    await extras.loadServerStickersForSettings('srv-1');
    const btn = document.querySelector('#server-sticker-list .delete-emoji-btn');
    assert.ok(btn, 'sticker delete button renders');
    btn.click();
    btn.click();
    assert.equal(deleteCalls, 1, 'a second click while a deletion is in flight must not repeat it');
    assert.equal(btn.disabled, true, 'delete button is disabled in flight');
    assert.equal(btn.getAttribute('aria-busy'), 'true', 'delete busy state is exposed');
});
