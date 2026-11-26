// Regression test for a gateway state-key gap in live-update.js.
//
// `safeStateKey` rejected only `__proto__` / `constructor` / `prototype` as
// bucket ids. AppState buckets are plain objects, so a gateway id like
// "toString" or "valueOf" resolved to an inherited Object.prototype method
// instead of a fresh array. The following `.findIndex`/`.some`/`.filter` call
// then threw, aborting the whole dispatch so subscribers never fired.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

function freshState() {
    return {
        currentUser: null,
        currentServer: null,
        servers: [],
        channels: {},
        roles: {},
        bans: {},
        invites: {},
        webhooks: {},
        threads: {},
        relationships: [],
    };
}

globalThis.AppState = freshState();
await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

const INHERITED_KEYS = [
    'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf',
    'propertyIsEnumerable', 'toLocaleString', '__defineGetter__',
    '__lookupGetter__',
];

test('inherited-name gateway ids never abort a dispatch or enter the state maps', () => {
    for (const key of INHERITED_KEYS) {
        globalThis.AppState = freshState();
        const seen = [];
        const subscriber = (d) => seen.push(d);
        LiveUpdate.on('GUILD_ROLE_CREATE', subscriber);
        try {
            assert.doesNotThrow(
                () => LiveUpdate.handleGateway('GUILD_ROLE_CREATE', {
                    guild_id: key, role: { id: '1', name: 'poison' },
                }),
                `guild_id="${key}" must not abort the dispatch`,
            );
            assert.deepEqual(Object.keys(AppState.roles), [],
                `id "${key}" must not enter the state maps`);
            assert.equal(seen.length, 1,
                `subscribers must still be notified for id "${key}"`);
        } finally {
            LiveUpdate.off('GUILD_ROLE_CREATE', subscriber);
        }
    }
});

test('every gateway state handler survives inherited-name ids', () => {
    for (const key of INHERITED_KEYS) {
        globalThis.AppState = freshState();
        assert.doesNotThrow(() => {
            LiveUpdate.handleGateway('GUILD_ROLE_CREATE', { guild_id: key, role: { id: '1' } });
            LiveUpdate.handleGateway('GUILD_ROLE_UPDATE', { guild_id: key, role: { id: '1' } });
            LiveUpdate.handleGateway('GUILD_ROLE_DELETE', { guild_id: key, role_id: '1' });
            LiveUpdate.handleGateway('GUILD_BAN_ADD', { guild_id: key, user_id: '1' });
            LiveUpdate.handleGateway('GUILD_BAN_REMOVE', { guild_id: key, user_id: '1' });
            LiveUpdate.handleGateway('INVITE_CREATE', { guild_id: key, invite: { code: 'x' } });
            LiveUpdate.handleGateway('INVITE_DELETE', { guild_id: key, code: 'x' });
            LiveUpdate.handleGateway('THREAD_CREATE', { parent_id: key, id: '1' });
            LiveUpdate.handleGateway('THREAD_UPDATE', { parent_id: key, id: '1' });
            LiveUpdate.handleGateway('THREAD_DELETE', { parent_id: key, id: '1' });
            LiveUpdate.handleGateway('WEBHOOKS_UPDATE', { guild_id: key });
        }, `id "${key}" must not abort any state handler`);
    }
});

test('legitimate snowflake string ids still update the state maps', () => {
    globalThis.AppState = freshState();
    LiveUpdate.handleGateway('GUILD_ROLE_CREATE', {
        guild_id: '123456789', role: { id: '7', name: 'mods' },
    });
    assert.equal(AppState.roles['123456789'].length, 1);
    assert.equal(AppState.roles['123456789'][0].name, 'mods');
});
