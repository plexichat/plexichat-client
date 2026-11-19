// Regression: hasPermission() used inherited property lookups on both the
// per-server permission map (`AppState.permissions[serverId]`) and on each
// permission key (`perms['administrator']`, `perms['*']`). Because `serverId`
// can come from a URL / invite / server payload and the map is populated with
// `AppState.permissions[serverId] = perms`, a hostile id such as `__proto__` or
// any prototype pollution (Object.prototype.administrator = true) could grant
// admin UI controls without a real server-side grant. The owner short-circuit
// also compared String(undefined) === String(undefined), granting owner rights
// when both owner_id and the loaded user were absent.
//
// The fix reads only own properties and requires both ids for the owner bypass.
// All legitimate grants keep working.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

globalThis.AppState = {
    servers: [],
    currentUser: { id: '1000000000000000001' },
    permissions: {},
};

const { hasPermission } = await import(
    '../../src/js/modules/servers/permissions.js'
);

function reset() {
    AppState.servers = [];
    AppState.currentUser = { id: '1000000000000000001' };
    AppState.permissions = {};
    delete Object.prototype.administrator;
    delete Object.prototype['*'];
    delete Object.prototype['server.manage'];
    delete Object.prototype['channels.*'];
    delete Object.prototype.s1;
}

test('inherited grants from a polluted Object.prototype are ignored', () => {
    reset();
    try {
        Object.prototype.administrator = true;
        Object.prototype['*'] = true;
        Object.prototype['server.manage'] = true;

        // No own entry, but the prototype supplies a fake permission map.
        // The old inherited lookup resolved this to a truthy object and then
        // inherited `administrator` from it.
        Object.prototype.s1 = { administrator: true };
        assert.equal(hasPermission('s1', 'server.manage'), false);
        assert.equal(hasPermission('s1', 'channels.view'), false);

        // Even an own entry with unrelated keys must not inherit admin/wildcards.
        AppState.permissions.s2 = { 'messages.send': true };
        assert.equal(hasPermission('s2', 'server.manage'), false);
        assert.equal(hasPermission('s2', 'administrator'), false);
    } finally {
        reset();
    }
});

test('prototype-key server ids do not resolve to inherited objects', () => {
    reset();
    try {
        Object.prototype.administrator = true;
        Object.prototype['*'] = true;

        // These used to read Object.prototype / Object via inherited lookup.
        for (const hostileId of ['__proto__', 'constructor', 'toString']) {
            assert.equal(hasPermission(hostileId, 'administrator'), false,
                `${hostileId} must not be treated as a permission map`);
        }
    } finally {
        reset();
    }
});

test('legitimate own grants (direct, admin, namespace wildcard, global wildcard) still work', () => {
    reset();
    AppState.permissions.s3 = { 'server.manage': true };
    assert.equal(hasPermission('s3', 'server.manage'), true);

    AppState.permissions.s4 = { administrator: true };
    assert.equal(hasPermission('s4', 'anything.at.all'), true);

    AppState.permissions.s5 = { 'channels.*': true };
    assert.equal(hasPermission('s5', 'channels.view'), true);
    assert.equal(hasPermission('s5', 'roles.manage'), false);

    AppState.permissions.s6 = { '*': true };
    assert.equal(hasPermission('s6', 'roles.manage'), true);

    assert.equal(hasPermission('missing', 'server.manage'), false);
});

test('owner bypass needs both owner_id and a loaded viewer id', () => {
    reset();
    AppState.servers = [{ id: 's7' }]; // no owner_id
    AppState.currentUser = null;       // not loaded yet

    // Previously "undefined" === "undefined" granted every permission.
    assert.equal(hasPermission('s7', 'server.manage'), false);
    assert.equal(hasPermission('s7', 'administrator'), false);

    // A real owner still gets the bypass.
    AppState.servers = [{ id: 's7', owner_id: '1000000000000000001' }];
    AppState.currentUser = { id: '1000000000000000001' };
    assert.equal(hasPermission('s7', 'delete.everything'), true);
});
