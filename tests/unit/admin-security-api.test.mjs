import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { Window } from 'happy-dom';

// Agent 1 M25 (dead-code half): the five admin security helpers formerly in
// src/js/api/security.js (adminGetBlockedIPs, adminBlockIP, adminUnblockIP,
// adminForceLogout, adminLogoutAllUsers) were exported via api/index.js but
// never invoked anywhere in the client — grep showed zero call sites outside
// their own definitions and this test, and no admin UI surface exists in this
// repo to wire them into. The parseInt snowflake bug is moot once the helpers
// are gone. These tests pin the removal decision: the module must stay gone,
// the facade must not re-expose the names, and facade assembly must otherwise
// remain intact.

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const here = dirname(fileURLToPath(import.meta.url));
const securityPath = resolve(here, '../../src/js/api/security.js');
const indexPath = resolve(here, '../../src/js/api/index.js');

// Importing the aggregate assembles every remaining domain module onto the
// shared facade.
await import('../../src/js/api/index.js');
const { PlexiAPI } = await import('../../src/js/api/facade.js');

const REMOVED_HELPERS = [
    'adminGetBlockedIPs',
    'adminBlockIP',
    'adminUnblockIP',
    'adminForceLogout',
    'adminLogoutAllUsers',
];

test('the dead admin security module stays removed', () => {
    assert.equal(
        existsSync(securityPath),
        false,
        'src/js/api/security.js must not exist (dead admin helpers removed)',
    );
});

test('api/index.js no longer re-exports the security module', () => {
    const source = readFileSync(indexPath, 'utf8');
    assert.ok(
        !source.includes('./security.js'),
        'index.js must not import ./security.js',
    );
    assert.ok(
        !source.includes('...security'),
        'index.js must not spread a security module into the facade',
    );
});

test('the assembled PlexiAPI exposes none of the removed admin helpers', () => {
    for (const name of REMOVED_HELPERS) {
        assert.equal(
            PlexiAPI[name],
            undefined,
            `${name} must not remain on the aggregated facade`,
        );
    }
});

test('importing the removed security module fails', async () => {
    await assert.rejects(
        () => import('../../src/js/api/security.js'),
        'importing the deleted module must throw',
    );
});

test('facade assembly still works after the removal', () => {
    // Spot-check that unrelated domain methods survived the index.js edit.
    assert.equal(typeof PlexiAPI.request, 'function');
    assert.equal(typeof PlexiAPI.init, 'function');
    assert.equal(typeof PlexiAPI.getMe, 'function');
});
