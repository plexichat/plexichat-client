import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Window } from 'happy-dom';

// The api modules use Vite-style extensionless relative imports in places.
register(new URL('./extensionless-imports.mjs', import.meta.url));

// core.js touches window/localStorage (guarded, but the happy-dom globals
// keep every top-level path safe under Node).
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

const here = dirname(fileURLToPath(import.meta.url));

// Recorded fetch traffic so tests pin exact endpoints + payloads.
const calls = [];
globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    let body;
    try {
        body = options.body ? JSON.parse(options.body) : undefined;
    } catch {
        body = options.body;
    }
    calls.push({ method, url: String(url), body });
    let payload = { success: true };
    if (method === 'GET' && String(url).endsWith('/users/@me/messaging-settings')) {
        payload = {
            read_receipts_enabled: false,
            typing_indicators_enabled: true,
            compact_messages_enabled: true,
            allow_dms_from: 'friends',
        };
    }
    return {
        status: 200,
        headers: { get: () => null },
        json: async () => payload,
    };
};

const { state } = await import('../../src/js/api/state.js');
const core = await import('../../src/js/api/core.js');
const settings = await import('../../src/js/api/settings.js');
const users = await import('../../src/js/api/users.js');
const theme = await import('../../src/js/ui/theme.js');

state.baseUrl = 'https://test.invalid/api/v1';

beforeEach(async () => {
    calls.length = 0;
    await core.invalidateCache();
});

function callsTo(suffix, method) {
    return calls.filter(
        (c) => c.url.endsWith(suffix) && (!method || c.method === method),
    );
}

// Silence the intentional deprecation warnings so test output stays clean.
async function quietly(fn) {
    const orig = console.warn;
    console.warn = () => {};
    try {
        return await fn();
    } finally {
        console.warn = orig;
    }
}

test('single source: users.js re-exports the canonical settings implementation', () => {
    for (const name of [
        'getSettings',
        'getSetting',
        'setSettingsBulk',
        'setSetting',
        'deleteSetting',
        'getMessagingSettings',
        'updateMessagingSettings',
    ]) {
        assert.equal(
            users[name],
            settings[name],
            `users.${name} must be the identical function reference as settings.${name}`,
        );
    }
});

test('read_receipts write goes ONLY to the validated messaging API, never the KV store', async () => {
    const result = await quietly(() =>
        users.setSetting('read_receipts_enabled', true),
    );
    assert.deepEqual(result, { success: true });
    const patches = callsTo('/users/@me/messaging-settings', 'PATCH');
    assert.equal(patches.length, 1, 'exactly one messaging-settings PATCH expected');
    assert.deepEqual(patches[0].body, { read_receipts_enabled: true });
    assert.deepEqual(
        callsTo('/users/@me/settings/bulk', 'PUT'),
        [],
        'messaging keys must never be written to the KV bulk store',
    );
    assert.deepEqual(
        calls.filter((c) => c.method === 'PUT' && c.url.includes('/users/@me/settings/')),
        [],
        'no direct KV single-key write for messaging keys either',
    );
});

test('setSettingsBulk splits messaging keys from KV keys (no dual write)', async () => {
    const result = await users.setSettingsBulk({
        read_receipts_enabled: false,
        theme: 'ocean',
    });
    assert.ok(!result.error, `mixed batch must succeed, got ${JSON.stringify(result)}`);
    const patches = callsTo('/users/@me/messaging-settings', 'PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].body, { read_receipts_enabled: false });
    const bulks = callsTo('/users/@me/settings/bulk', 'PUT');
    assert.equal(bulks.length, 1);
    assert.deepEqual(
        bulks[0].body,
        { theme: 'ocean' },
        'KV bulk payload must not contain the messaging-owned key',
    );
});

test('messaging-only bulk goes ONLY to the validated API', async () => {
    const result = await settings.setSettingsBulk({
        typing_indicators_enabled: true,
    });
    assert.ok(!result.error);
    assert.equal(callsTo('/users/@me/messaging-settings', 'PATCH').length, 1);
    assert.deepEqual(callsTo('/users/@me/settings/bulk', 'PUT'), []);
});

test('read_receipts reads come from the validated API, never a stale KV copy', async () => {
    const result = await users.getSetting('read_receipts_enabled');
    assert.deepEqual(result, { key: 'read_receipts_enabled', value: false });
    assert.equal(callsTo('/users/@me/messaging-settings', 'GET').length, 1);
    assert.deepEqual(
        calls.filter(
            (c) =>
                c.method === 'GET' &&
                c.url.includes('/users/@me/settings/read_receipts_enabled'),
        ),
        [],
        'must not read messaging keys from the KV store',
    );
});

test('non-messaging reads still use the KV store', async () => {
    await users.getSetting('theme');
    assert.equal(callsTo('/users/@me/settings/theme', 'GET').length, 1);
    assert.deepEqual(callsTo('/users/@me/messaging-settings', 'GET'), []);
});

test('legacy string toggles are normalized so the validator never 400s', async () => {
    const result = await users.updateMessagingSettings({
        read_receipts_enabled: 'true',
        typing_indicators_enabled: 'false',
        allow_dms_from: 'none',
    });
    assert.deepEqual(result, { success: true });
    const patches = callsTo('/users/@me/messaging-settings', 'PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].body, {
        read_receipts_enabled: true,
        typing_indicators_enabled: false,
        allow_dms_from: 'none',
    });
});

test('deleteSetting refuses messaging keys instead of touching the wrong store', async () => {
    const result = await quietly(() =>
        settings.deleteSetting('read_receipts_enabled'),
    );
    assert.ok(
        result && result.error,
        'messaging-owned keys have no KV delete; must fail closed with an error',
    );
    assert.deepEqual(
        calls.filter((c) => c.method === 'DELETE'),
        [],
        'no DELETE may hit any store for a messaging-owned key',
    );
});

test('deleteSetting still deletes ordinary KV keys', async () => {
    const result = await settings.deleteSetting('theme');
    assert.deepEqual(result, { success: true });
    assert.equal(callsTo('/users/@me/settings/theme', 'DELETE').length, 1);
});

function extractMessagingKeySet(source) {
    const start = source.indexOf('MESSAGING_SETTING_KEYS = new Set([');
    assert.ok(start !== -1, 'MESSAGING_SETTING_KEYS set literal must exist');
    const end = source.indexOf('])', start);
    const literal = source.slice(start, end);
    return [...literal.matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
}

test('ui/theme.js messaging-key mirror matches the canonical api/settings.js set', () => {
    const canonical = [...settings.MESSAGING_SETTING_KEYS].sort();
    assert.deepEqual(
        canonical,
        [
            'allow_dms_from',
            'compact_messages_enabled',
            'read_receipts_enabled',
            'typing_indicators_enabled',
        ],
    );
    const themeSrc = readFileSync(join(here, '../../src/js/ui/theme.js'), 'utf8');
    assert.deepEqual(
        extractMessagingKeySet(themeSrc),
        canonical,
        'ui/theme.js mirror drifted from api/settings.js single source of truth',
    );
});

test('syncSettingToCloud sends real booleans, not string-only coercions', async () => {
    const seen = [];
    window.PlexiAPI = {
        updateMessagingSettings: async (data) => {
            seen.push({ api: 'messaging', data });
            return { success: true };
        },
        setSetting: async (key, value) => {
            seen.push({ api: 'kv', key, value });
            return { success: true };
        },
    };
    const origWarn = console.warn;
    console.warn = () => {};
    try {
        theme.syncSettingToCloud('read_receipts_enabled', true, 0);
        theme.syncSettingToCloud('typing_indicators_enabled', 'false', 0);
        theme.syncSettingToCloud('allow_dms_from', 'none', 0);
        theme.syncSettingToCloud('theme', 'ocean', 0);
        await new Promise((resolve) => {
            setTimeout(resolve, 50);
        });
    } finally {
        console.warn = origWarn;
    }
    const messaging = seen.filter((s) => s.api === 'messaging');
    assert.equal(messaging.length, 3);
    assert.deepEqual(messaging[0].data, { read_receipts_enabled: true });
    assert.deepEqual(messaging[1].data, { typing_indicators_enabled: false });
    assert.deepEqual(
        messaging[2].data,
        { allow_dms_from: 'none' },
        'enum values must pass through, never be coerced to a boolean',
    );
    const kv = seen.filter((s) => s.api === 'kv');
    assert.equal(kv.length, 1);
    assert.deepEqual(kv[0], { api: 'kv', key: 'theme', value: 'ocean' });
});
