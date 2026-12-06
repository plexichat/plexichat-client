// Scalar regression for the config scope-key derivation hoist.
// configCacheKey() used to rebuild a trailing-slash RegExp and a normalized
// base-URL string for every Stash item/server scope in a config/list path.
// No DOM, no deep-diff: only counters, key strings and cache decisions.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    clearConfigCache,
    resetConfigStats,
    configCacheKey,
    configStats,
    fetchScopedConfig,
    CONFIG_KEY_BASE_CAP,
} from '../../src/js/api/config-dedup.js';

test('scope keys across a list rebuild the base normalization only once', () => {
    clearConfigCache();
    resetConfigStats();
    assert.equal(configStats.keyBuilds, 0);
    const base = 'https://chat.example/api/v1/';
    const keys = [];
    for (let i = 0; i < 200; i += 1) {
        keys.push(configCacheKey(base, 'fp-' + (i % 4)));
    }
    assert.equal(configStats.keyBuilds, 1, '200 scoped keys share one base derivation');
    assert.equal(new Set(keys).size, 4, 'credential scopes remain distinct');
    assert.equal(keys[0], 'https://chat.example/api/v1|u:fp-0');
});

test('hoisted derivation is byte-identical to the inline one for edge inputs', () => {
    const cases = [
        ['https://x.example/api/', 'fp-A'],
        ['https://x.example/api////', 'fp-A'],
        ['https://x.example/api', ''],
        ['', 'fp'],
        [null, null],
        [undefined, undefined],
        [0, 'fp'],
        [false, 'fp'],
        ['https://x.example/api/', null],
    ];
    for (const [base, cred] of cases) {
        const expected = `${String(base ?? '').replace(/\/+$/, '')}|u:${String(cred ?? '')}`;
        assert.equal(configCacheKey(base, cred), expected, `key for ${String(base)}`);
    }
});

test('normalized-base memo is bounded and evicts the oldest entry', () => {
    clearConfigCache();
    resetConfigStats();
    for (let i = 0; i < CONFIG_KEY_BASE_CAP + 5; i += 1) {
        configCacheKey('https://s' + i + '.example/api/', 'fp');
    }
    const builds = configStats.keyBuilds;
    assert.equal(builds, CONFIG_KEY_BASE_CAP + 5, 'one build per distinct base URL');
    configCacheKey('https://s0.example/api/', 'fp');
    assert.equal(configStats.keyBuilds, builds + 1, 'evicted base is recomputed, never unbounded');
    configCacheKey('https://s' + (CONFIG_KEY_BASE_CAP + 4) + '.example/api/', 'fp');
    assert.equal(configStats.keyBuilds, builds + 1, 'most recent base stays cached');
});

test('fetchScopedConfig semantics are unchanged with the hoisted key builder', async () => {
    clearConfigCache();
    resetConfigStats();
    const scope = configCacheKey('https://chat.example/api/', 'fp-A');
    const state = { calls: 0 };
    const load = async () => { state.calls += 1; return { ok: true }; };
    const first = await fetchScopedConfig({ scope, load, now: () => 1000 });
    const second = await fetchScopedConfig({ scope, load, now: () => 1000 });
    assert.equal(state.calls, 1);
    assert.equal(configStats.fetches, 1);
    assert.equal(configStats.hits, 1);
    assert.equal(first, second);
    assert.equal(second.ok, true);
    assert.ok(configStats.keyBuilds >= 1, 'key builder still records one derivation');
});
