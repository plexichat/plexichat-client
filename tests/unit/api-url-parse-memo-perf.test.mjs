// Regression + before/after guard for the bounded URL-parse memo on the hot
// request path (api/url-safety.js). Every request goes through prepareFetch(),
// which used to construct two URL objects three times for the same target.
// The memo keeps that to one parse per distinct (value, resolved base) pair.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    URL_PARSE_MEMO_CAP,
    getUrlParseMemoStats,
    resetUrlParseMemoStats,
    invalidateUrlParseMemo,
    parseUrlUncached,
    isSafeSameOriginUrl,
    resolveSafeNavigationTarget,
    prepareFetch,
} = await import('../../src/js/api/url-safety.js');

const BASE = 'https://app.example/app.html';
const TARGET = '/api/v1/users/@me';
const OPTS = {
    base: BASE,
    credentials: 'include',
    headers: { Accept: 'application/json', Authorization: 'Bearer secret' },
};

function fresh() {
    invalidateUrlParseMemo();
    resetUrlParseMemoStats();
}

test('one prepareFetch costs one parse (was three) and repeats are free', () => {
    fresh();
    const first = prepareFetch(TARGET, OPTS);
    assert.ok(first);
    assert.equal(first.url, 'https://app.example/api/v1/users/@me');
    // Before: 3 x `new URL` pairs per call (cross-origin check, fetch target,
    // nested same-origin check). Now: the first parse seeds the memo and the
    // other two are hits on the very same key.
    assert.equal(getUrlParseMemoStats().computations, 1,
        'a single request must construct the URL pair only once');

    for (let i = 0; i < 500; i += 1) prepareFetch(TARGET, OPTS);
    assert.equal(getUrlParseMemoStats().computations, 1,
        'repeated identical requests must never re-run the parser');
});

test('before/after: memoized gate avoids all repeated parser work', (t) => {
    fresh();
    const rounds = 4000;

    // Count real WHATWG parser work instead of wall-clock time: comparing two
    // timing loops was noisy under load and used to fail even though the
    // memoized path did far less work. Instrument the URL constructor only
    // while the two loops run, then restore it before any assertion so no
    // other code observes the wrapper.
    const NativeURL = globalThis.URL;
    let constructions = 0;
    let beforeConstructions = 0;
    let afterConstructions = 0;
    let beforeComputations = 0;
    let afterWarmComputations = 0;
    let afterComputations = 0;
    let afterAllSafe = true;
    try {
        globalThis.URL = class CountingURL extends NativeURL {
            constructor(...args) {
                super(...args);
                constructions += 1;
            }
        };

        // "Before": the original work — a full URL pair parse on every call.
        for (let i = 0; i < rounds; i += 1) parseUrlUncached(TARGET, BASE);
        beforeConstructions = constructions;
        beforeComputations = getUrlParseMemoStats().computations; // uncached path never memoizes
        constructions = 0;

        // "After": identical validation through the memoized gate.
        if (!isSafeSameOriginUrl(TARGET, { base: BASE })) afterAllSafe = false;
        afterWarmComputations = getUrlParseMemoStats().computations;
        for (let i = 0; i < rounds; i += 1) {
            if (!isSafeSameOriginUrl(TARGET, { base: BASE })) afterAllSafe = false;
        }
        afterComputations = getUrlParseMemoStats().computations;
        afterConstructions = constructions;
    } finally {
        globalThis.URL = NativeURL;
    }

    t.diagnostic(`before/after over ${rounds} validations: ${beforeConstructions} -> ` +
        `${afterConstructions} URL constructions; parse computations ` +
        `${beforeComputations} -> ${afterWarmComputations}`);

    // Structural perf guarantee, independent of machine speed or load: the
    // uncached path parses a fresh pair per validation while the memoized path
    // parses once for all identical calls.
    assert.equal(beforeComputations, 0, 'the uncached baseline must not use the memo');
    assert.equal(beforeConstructions, rounds * 2,
        'the uncached path must construct a fresh URL pair on every validation');
    assert.equal(afterAllSafe, true, 'memoized hits must return the same decision');
    assert.equal(afterWarmComputations, 1, 'warming the memo must parse the target once');
    assert.equal(afterComputations, 1, 'memoized hits must never re-run the parser');
    assert.equal(afterConstructions, 2, 'memoized hits must not construct URL objects');
    assert.ok(afterConstructions * 100 <= beforeConstructions,
        `memoized gate (${afterConstructions} URL constructions) should avoid ` +
        `essentially all parser work vs uncached (${beforeConstructions})`);
});

test('cache is bounded and evicts LRU under a stream of unique urls', () => {
    fresh();
    const total = URL_PARSE_MEMO_CAP + 64;
    for (let i = 0; i < total; i += 1) {
        isSafeSameOriginUrl(`/api/items/${i}?n=${i}`, { base: BASE });
    }
    const stats = getUrlParseMemoStats();
    assert.equal(stats.computations, total);
    assert.ok(stats.size <= URL_PARSE_MEMO_CAP,
        `memo grew to ${stats.size}, cap is ${URL_PARSE_MEMO_CAP}`);
    assert.equal(stats.size, URL_PARSE_MEMO_CAP);
});

test('guards still run on hits and misses; shape-rejected values are never parsed', () => {
    fresh();
    // A safe value is memoized.
    assert.equal(isSafeSameOriginUrl('/app.html', { base: BASE }), true);
    assert.equal(getUrlParseMemoStats().size, 1);
    assert.equal(getUrlParseMemoStats().computations, 1);

    // Values refused by the cheap shape guards (type, empty, control chars,
    // leading authority) must be rejected before `new URL` and never cached.
    const shapeRejected = [
        '//evil.example/phish',
        '/\\evil.example/phish',
        '\\\\evil.example\\phish',
        '/app.html\njavascript:alert(1)',
        '  ',
        '',
        null,
        undefined,
        42,
    ];
    for (const value of shapeRejected) {
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), false, String(value));
        assert.equal(resolveSafeNavigationTarget(value, '/index.html', { base: BASE }), '/index.html');
    }
    assert.equal(getUrlParseMemoStats().computations, 1,
        'shape-rejected values must never reach the parser');
    assert.equal(getUrlParseMemoStats().size, 1,
        'shape-rejected values must not occupy cache slots');

    // Values that parse but are unsafe are still refused by the semantic
    // checks on every call, cached parse or not.
    const semanticallyUnsafe = [
        'javascript:alert(1)',
        'data:text/html,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'blob:https://evil.example/uuid',
        'https://evil.example/phish',
        'https://user:pass@app.example/app.html',
    ];
    for (const value of semanticallyUnsafe) {
        assert.equal(isSafeSameOriginUrl(value, { base: BASE }), false, String(value));
        assert.equal(resolveSafeNavigationTarget(value, '/index.html', { base: BASE }), '/index.html');
    }
});

test('base (origin) is part of the key: no stale cross-origin parse', () => {
    fresh();
    const a = 'https://a.example/app.html';
    const b = 'https://b.example/app.html';

    assert.equal(isSafeSameOriginUrl('/x', { base: a }), true);
    assert.equal(isSafeSameOriginUrl('/x', { base: b }), true);
    assert.equal(getUrlParseMemoStats().computations, 2,
        'the same value against two bases must parse twice');

    // The cached parse for one origin must not make a foreign absolute URL
    // appear same-origin, in either direction.
    assert.equal(isSafeSameOriginUrl('https://a.example/x', { base: b }), false);
    assert.equal(isSafeSameOriginUrl('https://b.example/x', { base: a }), false);
    // prepareFetch permits cross-origin targets only with credentials stripped;
    // the cached same-origin parse for `/x` must not change that decision.
    const foreign = prepareFetch('https://evil.example/x', { ...OPTS, base: a });
    assert.equal(foreign.crossOrigin, true);
    assert.equal(foreign.credentials, 'omit');
    assert.equal(foreign.url, 'https://evil.example/x');
    assert.equal(foreign.headers.Authorization, undefined);
});

test('invalidate drops every entry and the next call re-parses', () => {
    fresh();
    isSafeSameOriginUrl(TARGET, { base: BASE });
    isSafeSameOriginUrl(TARGET, { base: BASE });
    assert.equal(getUrlParseMemoStats().size, 1);

    invalidateUrlParseMemo();
    resetUrlParseMemoStats();
    assert.equal(getUrlParseMemoStats().size, 0);
    isSafeSameOriginUrl(TARGET, { base: BASE });
    assert.equal(getUrlParseMemoStats().computations, 1);
    assert.equal(getUrlParseMemoStats().size, 1);
});
