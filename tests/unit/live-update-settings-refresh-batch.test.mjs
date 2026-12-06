// Regression: a burst of gateway settings events (role/ban/invite/webhook
// changes) used to fire one full REST refetch per frame while the matching
// settings tab was open. The loader always fetches the whole list, so all but
// the first call in a burst were redundant. Refetches are now coalesced to one
// per (tab, server) per microtask; the tab-visibility guard, every state merge
// and every subscriber emit are preserved. Call counts only, no timing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.AppState = {
    currentServer: { id: 'g1' },
    roles: {}, bans: {}, invites: {}, webhooks: {},
};
window.AppState = globalThis.AppState;

await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

function openTab(id) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
    return el;
}

function reset() {
    document.body.innerHTML = '';
    AppState.roles = {};
    AppState.bans = {};
    AppState.invites = {};
    AppState.webhooks = {};
    const loads = [];
    globalThis.loadServerRoles = (id) => loads.push(['roles', String(id)]);
    globalThis.loadServerBans = (id) => loads.push(['bans', String(id)]);
    globalThis.loadServerInvites = (id) => loads.push(['invites', String(id)]);
    globalThis.loadServerWebhooks = (id) => loads.push(['webhooks', String(id)]);
    return loads;
}

test('a burst of role events refetches the open tab once, not once per frame', async () => {
    const loads = reset();
    openTab('roles-list');

    for (let i = 0; i < 200; i += 1) {
        LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', {
            guild_id: 'g1', role: { id: 'r' + i, name: 'role-' + i },
        });
    }

    assert.equal(loads.length, 0, 'nothing refetches while the burst is being applied');
    assert.equal(AppState.roles.g1.length, 200, 'every role merge still lands');
    await Promise.resolve();
    assert.deepEqual(loads, [['roles', 'g1']], 'one full refetch for the whole burst');
});

test('a hidden tab or hidden modal never schedules a refetch', async () => {
    const loads = reset();
    const hidden = openTab('roles-list');
    hidden.classList.add('hidden');
    LiveUpdate.handleGateway('GUILD_ROLE_CREATE', { guild_id: 'g1', role: { id: 'r1' } });
    await Promise.resolve();
    assert.equal(loads.length, 0, 'a hidden tab is not refetched');

    document.body.innerHTML = '';
    const modal = document.createElement('div');
    modal.className = 'modal hidden';
    const tab = document.createElement('div');
    tab.id = 'roles-list';
    modal.appendChild(tab);
    document.body.appendChild(modal);
    LiveUpdate.handleGateway('GUILD_ROLE_CREATE', { guild_id: 'g1', role: { id: 'r2' } });
    await Promise.resolve();
    assert.equal(loads.length, 0, 'a tab inside a hidden modal is not refetched');
});

test('distinct servers in one burst each keep their own refetch', async () => {
    const loads = reset();
    openTab('roles-list');

    LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', { guild_id: 'g1', role: { id: 'r1' } });
    LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', { guild_id: 'g2', role: { id: 'r2' } });
    LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', { guild_id: 'g1', role: { id: 'r3' } });
    await Promise.resolve();

    assert.deepEqual(loads.sort(), [['roles', 'g1'], ['roles', 'g2']]);
    assert.equal(AppState.roles.g1.length, 2);
    assert.equal(AppState.roles.g2.length, 1);
});

test('one failing loader does not abort the other refetches in the batch', async () => {
    const loads = reset();
    openTab('roles-list');
    openTab('bans-list');
    globalThis.loadServerRoles = () => { throw new Error('loader exploded'); };

    LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', { guild_id: 'g1', role: { id: 'r1' } });
    LiveUpdate.handleGateway('GUILD_BAN_ADD', { guild_id: 'g1', user_id: 'u1' });

    const realWarn = console.warn;
    console.warn = () => {};
    try {
        await Promise.resolve();
    } finally {
        console.warn = realWarn;
    }
    assert.deepEqual(loads, [['bans', 'g1']], 'later refetches still run after a failure');
});

test('coalescing refetches does not drop subscriber emits', async () => {
    const loads = reset();
    openTab('roles-list');
    let seen = 0;
    const handler = () => { seen += 1; };
    LiveUpdate.on('GUILD_ROLE_UPDATE', handler);
    try {
        for (let i = 0; i < 12; i += 1) {
            LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', {
                guild_id: 'g1', role: { id: 'r' + i },
            });
        }
    } finally {
        LiveUpdate.off('GUILD_ROLE_UPDATE', handler);
    }
    await Promise.resolve();

    assert.equal(seen, 12, 'every gateway event still emits once');
    assert.deepEqual(loads, [['roles', 'g1']]);
});
