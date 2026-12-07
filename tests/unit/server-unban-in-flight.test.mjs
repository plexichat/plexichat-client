// Regression: the Unban button in the server bans settings tab calls the
// state-changing PlexiAPI.unbanMember from an async click handler. The handler
// has no in-flight guard and does not close/dismiss any modal on click, so a
// rapid double-click issued two unban requests for the same user. Guard the
// mutation with an account-scoped in-flight Set and release it in `finally` so
// a refused unban can be retried. Scalar / boolean assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.showElementLoading = () => {};

const SERVER = 's1';
const USER = 'u1';

let unbanCalls = [];

function signInAs(userId) {
    const state = {
        currentUser: userId == null ? null : { id: userId },
        currentServer: { id: SERVER },
    };
    globalThis.AppState = state;
    win.AppState = state;
}

function setupUnban(impl) {
    unbanCalls = [];
    globalThis.PlexiAPI = {
        getBans: async () => [{ user_id: USER, user: { username: 'baduser' } }],
        unbanMember: (serverId, userId) => {
            unbanCalls.push({ serverId, userId });
            return impl(serverId, userId);
        },
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((r) => setImmediate(r));

await import('../../src/js/modules/servers/parts/server-settings-data.js');

async function renderUnbanButton() {
    document.getElementById('bans-list')?.remove();
    const list = document.createElement('div');
    list.id = 'bans-list';
    document.body.appendChild(list);
    await win.loadServerBans(SERVER);
    const btn = list.querySelector('.unban-btn');
    assert.ok(btn, 'an unban button renders for the banned user');
    return btn;
}

test('a second unban click while the first request is in flight is ignored', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupUnban(() => gate.promise);

    const btn = await renderUnbanButton();
    btn.click();
    btn.click();
    const callsAfterDoubleClick = unbanCalls.length;

    gate.resolve({});
    await gate.promise;
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a rapid double-click must issue only one unban request');
    assert.equal(unbanCalls.length, 1, 'still one request once the first settles');
});

test('a refused unban releases the guard so it can be retried', async () => {
    signInAs('user-a');
    setupUnban((serverId, userId) =>
        unbanCalls.length === 1 ? Promise.resolve({ error: { message: 'failed' } }) : Promise.resolve({}));

    const btn = await renderUnbanButton();
    btn.click();
    await settle();
    btn.click();
    await settle();

    assert.equal(unbanCalls.length, 2, 'a refused unban can be retried after the guard is released');
});

test('a pending unban guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupUnban(() => gate.promise);

    const btn = await renderUnbanButton();
    btn.click();
    assert.equal(unbanCalls.length, 1, 'user-a has a pending unban');

    signInAs('user-b');
    const otherBtn = await renderUnbanButton();
    otherBtn.click();
    assert.equal(unbanCalls.length, 2, 'the new account may unban the same user independently');

    gate.resolve({});
    await gate.promise;
    await settle();
});
