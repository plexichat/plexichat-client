import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// Agent 1 M25: the admin security API used to coerce the target user id with
// parseInt, corrupting snowflake ids above Number.MAX_SAFE_INTEGER. It now
// sends the id as a string. These tests pin that behaviour and prove the
// helpers are reachable on the assembled PlexiAPI facade (they were flagged
// as dead code).

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const core = await import('../../src/js/api/core.js');
const security = await import('../../src/js/api/security.js');
// Importing the aggregate assembles every domain module (including security)
// onto the shared facade.
await import('../../src/js/api/index.js');
const { PlexiAPI } = await import('../../src/js/api/facade.js');

await core.init('https://example.test/api/v1', 'test-token');

let calls = [];
globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    });
};

test('adminForceLogout sends the user id as a string (snowflake-safe)', async () => {
    calls = [];
    const snowflake = '9007199254740993'; // > Number.MAX_SAFE_INTEGER

    await security.adminForceLogout(snowflake);

    const call = calls.at(-1);
    assert.ok(call, 'a request must be issued');
    assert.match(call.url, /\/admin\/security\/force-logout$/);
    const body = JSON.parse(call.options.body);
    assert.equal(body.user_id, snowflake);
    assert.equal(
        typeof body.user_id,
        'string',
        'the id must never be coerced through parseInt/Number',
    );
});

test('adminForceLogout stringifies numeric input', async () => {
    calls = [];
    const numeric = 1234567890123456789;

    await security.adminForceLogout(numeric);

    const body = JSON.parse(calls.at(-1).options.body);
    assert.equal(typeof body.user_id, 'string');
    // Numeric literals beyond 2^53 are already lossy at the call site, so
    // the contract is simply "serialise as a string, never through
    // parseInt". Callers that hold a snowflake as a number must pass it as a
    // string to preserve the exact id.
    assert.equal(body.user_id, String(numeric));
});

test('the assembled PlexiAPI exposes every admin security helper', () => {
    for (const name of [
        'adminGetBlockedIPs',
        'adminBlockIP',
        'adminUnblockIP',
        'adminForceLogout',
        'adminLogoutAllUsers',
    ]) {
        assert.equal(
            typeof PlexiAPI[name],
            'function',
            `${name} must be reachable on the aggregated facade`,
        );
    }
});

test('adminBlockIP posts the documented payload shape', async () => {
    calls = [];

    await security.adminBlockIP('203.0.113.7', 'abuse', 24);

    const call = calls.at(-1);
    assert.match(call.url, /\/admin\/security\/block-ip$/);
    const body = JSON.parse(call.options.body);
    assert.deepEqual(body, {
        ip_address: '203.0.113.7',
        reason: 'abuse',
        duration_hours: 24,
    });
});
