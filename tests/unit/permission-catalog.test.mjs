import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// F-8: the client permission catalog must stay a key-for-key mirror of the
// backend SERVER_PERMISSIONS vocabulary. The backend (validate_permission_dict
// in src/core/servers/permission_utils.py) rejects unknown keys and wildcards
// with a 400, so a UI checkbox for a key the backend does not define is a
// guaranteed 400 on save — and a missing key silently hides a grantable
// permission.
//
// The import touches `window`, so happy-dom globals must exist first.
const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;

// hasPermission reads AppState; only needed for the function to be defined.
globalThis.AppState = { servers: [], currentUser: null, permissions: {} };

const { AVAILABLE_PERMISSIONS } = await import(
    '../../src/js/modules/servers/permissions.js'
);

test('catalog defines webhooks.manage (backend SERVER_PERMISSIONS key)', () => {
    assert.equal(
        typeof AVAILABLE_PERMISSIONS['webhooks.manage'],
        'string',
        'webhooks.manage is grantable server-side and must be offered in the UI'
    );
});

test('catalog has no wildcard entry', () => {
    // The backend rejects "*" and "namespace.*" keys outright
    // (validate_permission_dict) — wildcards must never reach stored role
    // permissions, so the role-management UI must not offer one.
    assert.equal(AVAILABLE_PERMISSIONS['*'], undefined);
    const wildcardKeys = Object.keys(AVAILABLE_PERMISSIONS).filter((key) =>
        key.endsWith('.*')
    );
    assert.deepEqual(wildcardKeys, []);
});

test('every catalog key is a namespaced permission name', () => {
    // ``administrator`` is deliberately a bare key in the backend vocabulary
    // (SERVER_PERMISSIONS) too; everything else must be ``namespace.name``.
    const keys = Object.keys(AVAILABLE_PERMISSIONS);
    assert.equal(keys.length, 43, 'catalog mirrors the backend SERVER_PERMISSIONS vocabulary key-for-key, so the every() check below cannot pass vacuously on an empty catalog');
    const namespaced = keys.every(
        (key) => key === 'administrator' || /^[a-z_]+\.[a-z_]+$/.test(key)
    );
    assert.equal(namespaced, true, 'catalog keys must be dotted permission names');
});