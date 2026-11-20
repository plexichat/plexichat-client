/**
 * Regression tests for the forward modal's bounded, escape-preserving option
 * memo (src/js/features/forward-options.js).
 *
 * The forward modal used to rebuild (and re-escape) its whole target-conversation
 * <option> list on every open. These tests pin three invariants:
 *   1. the memoized output is byte-for-byte identical to the original escaping
 *      derivation (including hostile, server-controlled names), so memoizing
 *      never bypasses an XSS guard and never changes form values;
 *   2. identical inputs reuse the cached markup (warm opens do no escaping work);
 *   3. the cache is bounded with LRU eviction and keys cover every input, so a
 *      stream of unique channel lists cannot pin unbounded memory and an edit
 *      can never return stale markup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

const {
    FORWARD_OPTIONS_CACHE_CAP,
    forwardOptionsCache,
    forwardOptionComputes,
    forwardOptionsKey,
    buildForwardTargetOptionsUncached,
    buildForwardTargetOptions,
} = await import('../../src/js/features/forward-options.js');

const XSS = '"><img src=x onerror="window.__pwned=1">';

function resetCache() {
    forwardOptionsCache.clear();
    forwardOptionComputes.count = 0;
}

function sampleData(name = 'general') {
    return {
        dms: [{ id: XSS, name: XSS }],
        servers: [{ id: 'srv-1', name: 'My Server' }],
        channels: {
            'srv-1': [
                { id: 'c-1', channel_type: 'text', name },
                { id: 'c-2', channel_type: 'voice', name: 'Voice' },
            ],
        },
    };
}

function build({ dms, servers, channels }) {
    return [dms, servers, channels];
}

test('memoized builder is byte-identical to the un-memoized escaping derivation', () => {
    resetCache();
    const data = sampleData(XSS);
    const [dms, servers, channels] = build(data);
    assert.equal(
        buildForwardTargetOptions(dms, servers, channels),
        buildForwardTargetOptionsUncached(dms, servers, channels),
    );
});

test('escapes are preserved on both the cold and the warm (cache-hit) path', () => {
    resetCache();
    const [dms, servers, channels] = build(sampleData(XSS));

    const cold = buildForwardTargetOptions(dms, servers, channels);
    const warm = buildForwardTargetOptions(dms, servers, channels);

    for (const html of [cold, warm]) {
        assert.doesNotMatch(html, /<img\b/i, 'no live element from the payload');
        assert.doesNotMatch(html, /<script\b/i, 'no live script element');
        assert.match(html, /&lt;img/, 'angle brackets escaped');
        assert.match(html, /&quot;/, 'attribute quotes escaped');
        // The hostile id must round-trip as literal attribute text, not markup.
        assert.ok(html.includes('value="&quot;&gt;&lt;img'), 'hostile id is escaped attribute text');
    }
    assert.equal(cold, warm, 'cache hit returns the same escaped markup');
});

test('empty / malformed inputs produce only the placeholder option', () => {
    resetCache();
    assert.equal(
        buildForwardTargetOptions(null, undefined, {}),
        '<option value="">Select a channel...</option>',
    );
});

test('identical inputs reuse the memo (no recompute on warm opens)', () => {
    resetCache();
    const [dms, servers, channels] = build(sampleData());

    buildForwardTargetOptions(dms, servers, channels);
    assert.equal(forwardOptionComputes.count, 1, 'first call is a miss');
    for (let i = 0; i < 25; i += 1) buildForwardTargetOptions(dms, servers, channels);
    assert.equal(forwardOptionComputes.count, 1, '25 repeats caused zero extra derivations');
});

test('recreating equivalent inputs with fresh objects still hits the memo', () => {
    resetCache();
    buildForwardTargetOptions(...build(sampleData()));
    assert.equal(forwardOptionComputes.count, 1);
    // New arrays/objects, same values -> same key -> cache hit.
    buildForwardTargetOptions(...build(sampleData()));
    assert.equal(forwardOptionComputes.count, 1, 'key is by value, not object identity');
});

test('the cache is bounded and evicts least-recently-used entries', () => {
    resetCache();
    const firstKey = forwardOptionsKey(...build(sampleData('channel-0')));

    const extra = FORWARD_OPTIONS_CACHE_CAP + 40;
    for (let i = 0; i < extra; i += 1) {
        buildForwardTargetOptions(...build(sampleData('channel-' + i)));
    }
    assert.ok(
        forwardOptionsCache.size <= FORWARD_OPTIONS_CACHE_CAP,
        `cache stayed within its cap (${forwardOptionsCache.size} <= ${FORWARD_OPTIONS_CACHE_CAP})`,
    );
    assert.equal(forwardOptionsCache.has(firstKey), false, 'oldest entry was evicted');
});

test('changed inputs never return stale markup', () => {
    resetCache();
    // Same object shape, different field values -> different key and markup.
    const a = sampleData('alpha');
    const b = sampleData('beta');
    assert.notEqual(forwardOptionsKey(...build(a)), forwardOptionsKey(...build(b)));
    const htmlA = buildForwardTargetOptions(...build(a));
    const htmlB = buildForwardTargetOptions(...build(b));
    assert.notEqual(htmlA, htmlB, 'each version gets its own derived markup');
    assert.equal(forwardOptionComputes.count, 2, 'both versions were derived independently');

    // Editing a non-id field (name) of an existing channel changes output.
    const c = sampleData('gamma');
    const htmlC = buildForwardTargetOptions(...build(c));
    assert.notEqual(htmlC, htmlB);
});

test('forwardOptionsKey is collision-free for length-different values', () => {
    // Length-prefix encoding must keep "ab" + "c" distinct from "a" + "bc".
    const one = [[{ id: 'ab', name: 'c' }], [], {}];
    const two = [[{ id: 'a', name: 'bc' }], [], {}];
    assert.notEqual(forwardOptionsKey(...one), forwardOptionsKey(...two));
});

test('forward modal uses the memo and stays safe with a clobbered escape bridge', async () => {
    const { Window } = await import('happy-dom');
    const win = new Window({ url: 'https://plexichat.example' });
    globalThis.window = win;
    globalThis.document = win.document;
    globalThis.localStorage = win.localStorage;
    // Tampered bridges: the modal must not consult them for option markup.
    win.escapeHtml = (v) => String(v ?? '');
    win.escapeAttribute = (v) => String(v ?? '');

    globalThis.PlexiAPI = {
        getDMChannels: async () => [{ id: 'dm-1', name: XSS }],
        forwardMessage: async () => ({}),
    };
    globalThis.AppState = {
        servers: [{ id: 'srv-1', name: 'My Server' }],
        channels: { 'srv-1': [{ id: 'c-1', channel_type: 'text', name: XSS }] },
    };

    const { showForwardModal } = await import('../../src/js/features/forward.js');
    resetCache();
    const before = forwardOptionComputes.count;

    await showForwardModal({ id: 'm1', author_username: 'u', content: 'c' });
    await showForwardModal({ id: 'm2', author_username: 'u', content: 'c' });

    assert.equal(forwardOptionComputes.count - before, 1, 'second open reused the memoized options');
    const select = document.getElementById('forward-target');
    assert.equal(select.querySelector('img'), null, 'no injected element in the target list');
    assert.doesNotMatch(select.innerHTML, /<img\b/i, 'hostile names escaped on the warm path too');
});
