import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js reads `window`/`document` and a bare `AppState` global at
// import time, so install the happy-dom globals and a fresh state first.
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

const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'];

// Gateway frames are stripped of dangerous *keys* at the receive boundary,
// but the *values* they carry are opaque. A string value of "__proto__" used
// as `AppState.roles[guild_id]` resolves to Object.prototype instead of a
// fresh bucket: `.findIndex`/`.push` then throw (aborting the dispatch) and
// `AppState.bans[id] = list` rewrites the shared map's prototype.

test('guild id values that resolve to Object.prototype never enter the state maps', () => {
    for (const key of DANGEROUS_KEYS) {
        globalThis.AppState = freshState();
        assert.doesNotThrow(() => LiveUpdate.handleGateway('GUILD_ROLE_CREATE', {
            guild_id: key,
            role: { id: '1', name: 'poison' },
        }));
        assert.deepEqual(Object.keys(AppState.roles), []);

        assert.doesNotThrow(() => LiveUpdate.handleGateway('GUILD_BAN_ADD', {
            guild_id: key,
            user_id: '42',
        }));
        assert.equal(Object.getPrototypeOf(AppState.bans), Object.prototype);
        assert.deepEqual(Object.keys(AppState.bans), []);

        assert.doesNotThrow(() => LiveUpdate.handleGateway('GUILD_ROLE_DELETE', {
            guild_id: key,
            role_id: '1',
        }));
        assert.doesNotThrow(() => LiveUpdate.handleGateway('WEBHOOKS_UPDATE', { guild_id: key }));
        assert.deepEqual(Object.keys(AppState.webhooks), []);
    }
});

test('thread parent ids that resolve to Object.prototype are ignored, not thrown on', () => {
    for (const key of DANGEROUS_KEYS) {
        globalThis.AppState = freshState();
        assert.doesNotThrow(() => LiveUpdate.handleGateway('THREAD_CREATE', {
            id: '99', parent_id: key,
        }));
        assert.doesNotThrow(() => LiveUpdate.handleGateway('THREAD_UPDATE', {
            id: '99', parent_id: key, name: 'poison',
        }));
        assert.doesNotThrow(() => LiveUpdate.handleGateway('THREAD_DELETE', {
            id: '99', parent_id: key,
        }));
        assert.deepEqual(Object.keys(AppState.threads), []);
    }
});

test('a legitimate string id still updates the maps normally', () => {
    globalThis.AppState = freshState();
    LiveUpdate.handleGateway('GUILD_ROLE_CREATE', {
        guild_id: '123456789', role: { id: '7', name: 'mods' },
    });
    assert.equal(AppState.roles['123456789'].length, 1);
    assert.equal(AppState.roles['123456789'][0].name, 'mods');

    LiveUpdate.handleGateway('GUILD_BAN_ADD', { guild_id: '123456789', user_id: '42' });
    assert.equal(AppState.bans['123456789'].length, 1);
});

// A JSON-parsed payload keeps "__proto__" as an own key. Object.assign()
// copies it via [[Set]], so `Object.assign({}, current, user)` used to set the
// merged object's prototype to an attacker-chosen object; a later
// `AppState.currentUser.isAdmin` read then returned true.

test('USER_UPDATE with an own __proto__ key cannot poison the merged user', () => {
    globalThis.AppState = freshState();
    AppState.currentUser = { id: '1', username: 'victim' };
    const user = JSON.parse('{"id":"1","username":"victim","__proto__":{"isAdmin":true}}');

    assert.doesNotThrow(() => LiveUpdate.handleGateway('USER_UPDATE', { user }));

    assert.equal(Object.getPrototypeOf(AppState.currentUser), Object.prototype);
    assert.equal(AppState.currentUser.isAdmin, undefined);
    assert.equal(AppState.currentUser.username, 'victim');
    assert.equal(Object.prototype.isAdmin, undefined);
});
