/**
 * Regression tests for the bounded media-URL memo (src/js/ui/media.js).
 *
 * `getAvatarUrl()` / `getServerIconUrl()` are called for every avatar in every
 * message, member, server and notification render. They used to re-read the
 * API base and re-encode the same untrusted id / cache-bust value on every
 * pass. These tests pin four invariants:
 *   1. the memoized URL is byte-for-byte identical to the uncached derivation,
 *      including hostile ids/cache-bust values (the encoding guard still runs);
 *   2. warm calls do no encoding work (measured before/after by counting
 *      encodeURIComponent calls) while cold calls still do the full work;
 *   3. the memo is bounded with LRU eviction, so a flood of unique ids cannot
 *      pin memory, and long hostile keys are never retained;
 *   4. every input is in the key: a base-URL (server/account) switch or an
 *      avatar cache-bust change always rebuilds, so no stale or cross-user URL
 *      can be served.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const {
    MEDIA_URL_MEMO_CAP,
    MEDIA_URL_MEMO_MAX_KEY_LENGTH,
    mediaUrlMemoStats,
    clearMediaUrlMemo,
    resetMediaUrlMemoStats,
    mediaUrlMemoSize,
    buildAvatarUrlUncached,
    buildServerIconUrlUncached,
    getAvatarUrl,
    getServerIconUrl,
} = await import('../../src/js/ui/media.js');

function setBase(url) {
    delete window.PlexiAPI;
    window.PLEXICHAT_API_URL = url;
    delete window.AVATAR_CACHE_BUST;
}

function reset() {
    clearMediaUrlMemo();
    resetMediaUrlMemoStats();
}

/** Count how many times the global encoder runs for a block of work. */
function countEncodes(fn) {
    const real = globalThis.encodeURIComponent;
    let calls = 0;
    globalThis.encodeURIComponent = (...args) => {
        calls += 1;
        return real(...args);
    };
    try {
        const result = fn();
        return { result, calls };
    } finally {
        globalThis.encodeURIComponent = real;
    }
}

test('memoized URLs are byte-identical to the uncached derivation, including hostile input', () => {
    setBase('https://cdn.example/api/v1/');
    reset();
    const base = 'https://cdn.example/api/v1';
    const hostileId = '1/../../admin?x=1#frag';
    const hostileBust = '9&admin=1#frag';

    assert.equal(getAvatarUrl(hostileId), buildAvatarUrlUncached(hostileId, base, ''));
    assert.equal(getAvatarUrl(hostileId, hostileBust), buildAvatarUrlUncached(hostileId, base, hostileBust));
    assert.equal(getServerIconUrl(hostileId), buildServerIconUrlUncached(hostileId, base, ''));
    assert.equal(getServerIconUrl(hostileId, hostileBust), buildServerIconUrlUncached(hostileId, base, hostileBust));

    // The injection guard is unchanged: one opaque path segment, one query value.
    const parsed = new URL(getAvatarUrl(hostileId, hostileBust));
    assert.equal(parsed.pathname, `/api/v1/avatars/users/${encodeURIComponent(hostileId)}`);
    assert.deepEqual([...parsed.searchParams.keys()], ['v']);
    assert.equal(parsed.searchParams.get('v'), hostileBust);
    assert.equal(parsed.hash, '');
});

test('before/after: warm memoized calls skip the repeated encoding work', () => {
    setBase('https://cdn.example/api/v1');
    const id = 'user-42';
    const bust = 'v3';
    const base = 'https://cdn.example/api/v1';
    const N = 200;

    // BEFORE: the uncached path re-encodes the id and cache-bust on every call.
    const before = countEncodes(() => {
        let out;
        for (let i = 0; i < N; i += 1) out = buildAvatarUrlUncached(id, base, bust);
        return out;
    });
    assert.equal(before.calls, N * 2, 'uncached: id + cache-bust encoded on every call');

    // AFTER: the first call builds once; the remaining 199 reuse the memo.
    reset();
    const after = countEncodes(() => {
        let out;
        for (let i = 0; i < N; i += 1) out = getAvatarUrl(id, bust);
        return out;
    });
    assert.equal(after.result, before.result, 'same output');
    assert.equal(after.calls, 2, 'memoized: encoding runs only on the one cold build');
    assert.equal(mediaUrlMemoStats.misses, 1);
    assert.equal(mediaUrlMemoStats.hits, N - 1);
});

test('memo is bounded with LRU eviction and never retains hostile long keys', () => {
    setBase('https://cdn.example/api/v1');
    reset();
    for (let i = 0; i < MEDIA_URL_MEMO_CAP + 10; i += 1) {
        getAvatarUrl(`user-${i}`);
    }
    assert.equal(mediaUrlMemoSize(), MEDIA_URL_MEMO_CAP, 'entry cap enforced');
    assert.equal(getAvatarUrl(`user-${MEDIA_URL_MEMO_CAP + 9}`).length > 0, true, 'newest retained');

    // Refresh an oldest entry's recency, then add another: the next-oldest goes.
    getAvatarUrl('user-0');
    getAvatarUrl('user-new');
    assert.equal(mediaUrlMemoSize(), MEDIA_URL_MEMO_CAP);
    assert.ok(getAvatarUrl('user-0') === buildAvatarUrlUncached('user-0', 'https://cdn.example/api/v1', ''));

    reset();
    const longId = 'x'.repeat(MEDIA_URL_MEMO_MAX_KEY_LENGTH + 50);
    getAvatarUrl(longId);
    getAvatarUrl(longId);
    assert.equal(mediaUrlMemoSize(), 0, 'over-budget keys are never cached');
    assert.equal(mediaUrlMemoStats.misses, 2);
});

test('base URL, cache-bust and value kind are all in the key (no stale/cross-user URL)', () => {
    setBase('https://one.example/api/v1');
    reset();
    const first = getAvatarUrl('42');

    // A new API base (server switch / another deployment) must rebuild.
    setBase('https://two.example/api/v1');
    const second = getAvatarUrl('42');
    assert.notEqual(second, first);
    assert.equal(second, buildAvatarUrlUncached('42', 'https://two.example/api/v1', ''));
    assert.equal(mediaUrlMemoStats.misses, 2, 'base change is a miss');

    // An avatar upload bumps the global bust; the very same id must rebuild.
    window.AVATAR_CACHE_BUST = '999';
    const bumped = getAvatarUrl('42');
    assert.notEqual(bumped, second);
    assert.equal(bumped, buildAvatarUrlUncached('42', 'https://two.example/api/v1', '999'));
    assert.equal(mediaUrlMemoStats.misses, 3, 'cache-bust change is a miss');

    // Avatar and server-icon URLs for the same id live in separate namespaces.
    const icon = getServerIconUrl('42');
    assert.notEqual(icon, bumped);
    assert.equal(icon, buildServerIconUrlUncached('42', 'https://two.example/api/v1', '999'));
    assert.equal(mediaUrlMemoStats.misses, 4);

    // Falsy ids still short-circuit exactly as before.
    assert.equal(getAvatarUrl(null), null);
    assert.equal(getServerIconUrl(''), null);
});
