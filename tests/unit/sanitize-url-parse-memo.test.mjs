// Perf regression: sanitizeUrl sat on every render path (markdown links,
// avatars, sticker/emoji pickers, attachments, mentions) and constructed a fresh
// `new URL(trimmed, origin)` on every call, re-parsing the same strings over and
// over. It now uses a bounded LRU memo keyed by (value, resolved base origin).
//
// The memo must never weaken a guard: control-character and scheme checks run
// on EVERY call, failed parses are never cached, and an origin change
// invalidates the memo. These tests assert boolean conditions and measure the
// before/after parse counts with the module's own computation counter.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const ORIGIN_A = 'https://plexichat.example';
const windowA = new Window({ url: ORIGIN_A });
globalThis.window = windowA;
globalThis.document = windowA.document;

const sanitize = await import('../../src/js/ui/sanitize.js');
const {
    sanitizeUrl,
    sanitizeUrlUncached,
    getSanitizeUrlMemoStats,
    resetSanitizeUrlMemoStats,
    invalidateSanitizeUrlMemo,
    SANITIZE_URL_MEMO_CAP,
} = sanitize;

const VALUE = 'https://cdn.example/a.png?x=1';
const REPEAT = 50;

function fresh() {
    invalidateSanitizeUrlMemo();
    resetSanitizeUrlMemoStats();
}

// (1) Before: the uncached baseline parses once per call.
test('uncached sanitizeUrl parses on every call (before)', () => {
    globalThis.window = windowA;
    fresh();
    for (let i = 0; i < REPEAT; i += 1) {
        assert.equal(sanitizeUrlUncached(VALUE) === VALUE, true, 'uncached result is unchanged');
    }
    assert.equal(getSanitizeUrlMemoStats().computations === REPEAT, true,
        'uncached path performs one parse per call');
});

// (2) After: identical calls reuse a single parse.
test('memoized sanitizeUrl parses once for many identical calls (after)', () => {
    globalThis.window = windowA;
    fresh();
    for (let i = 0; i < REPEAT; i += 1) {
        assert.equal(sanitizeUrl(VALUE) === VALUE, true, 'memoized result is unchanged');
    }
    const stats = getSanitizeUrlMemoStats();
    assert.equal(stats.computations === 1, true, 'memoized path parses the repeated value once');
    assert.equal(stats.hits === REPEAT - 1, true, 'remaining calls are cache hits');
    assert.equal(stats.computations < REPEAT, true, 'after < before');
});

// (3) The bounded memo never exceeds its cap (attacker-supplied unique URLs).
test('memo is bounded by its LRU cap', () => {
    globalThis.window = windowA;
    fresh();
    for (let i = 0; i < SANITIZE_URL_MEMO_CAP + 25; i += 1) {
        sanitizeUrl(`https://cdn.example/${i}.png`);
    }
    assert.equal(getSanitizeUrlMemoStats().size === SANITIZE_URL_MEMO_CAP, true,
        'memo size stays at the cap');
});

// (4) Guards run on every call: the scheme allow-list is NOT baked into a hit.
test('scheme allow-list is evaluated on a cache hit, not frozen at first parse', () => {
    globalThis.window = windowA;
    fresh();
    const js = 'javascript:alert(1)';
    assert.equal(sanitizeUrl(js) === '', true, 'javascript: rejected by default');
    // Same (value, base) key is now cached with protocol 'javascript:'; a
    // different allow-list must still be honored on this cache hit.
    assert.equal(sanitizeUrl(js, ['javascript:']) === js, true,
        'per-call allow-list still gates the cached parse');
});

// (5) Control-character guard runs before the memo (never cached at all).
test('control-character guard rejects a value on every call', () => {
    globalThis.window = windowA;
    fresh();
    const evil = '/\t/evil.example/x.png';
    assert.equal(sanitizeUrl(evil) === '', true);
    assert.equal(sanitizeUrl(evil) === '', true);
    assert.equal(getSanitizeUrlMemoStats().computations === 0, true,
        'guarded values never reach the parser');
});

// (6) Failed parses are never cached and are retried on the next call.
test('failed parses are never cached', () => {
    globalThis.window = windowA;
    fresh();
    const malformed = 'http://host:99999/path'; // throws in new URL()
    assert.equal(sanitizeUrl(malformed) === '', true);
    assert.equal(sanitizeUrl(malformed) === '', true);
    assert.equal(getSanitizeUrlMemoStats().computations === 2, true,
        'a failed parse is re-attempted rather than memoized');
});

// (7) An origin change invalidates the memo and yields a new resolved URL.
test('origin change invalidates the memo', () => {
    fresh();
    const relative = '/img/a.png';
    globalThis.window = windowA;
    const first = sanitizeUrl(relative);
    assert.equal(first === `${ORIGIN_A}/img/a.png`, true, 'first origin resolves correctly');

    const windowB = new Window({ url: 'https://other.example' });
    globalThis.window = windowB;
    const second = sanitizeUrl(relative);
    assert.equal(second === 'https://other.example/img/a.png', true,
        'second origin resolves against its own base');
    assert.equal(first !== second, true, 'origin change changes the resolved URL');
    assert.equal(getSanitizeUrlMemoStats().computations === 2, true,
        'origin change forces a fresh parse (memo invalidated)');

    globalThis.window = windowA;
});
