// Perf + security regression for the server member sidebar hot path.
// createMemberItem() re-derives the presence token, avatar initials, escaped
// display name and sanitized avatar colour for every visible member on every
// presence / live-update rebuild. These tests pin the bounded LRU memoization
// added in ui/member-render-safety.js: same input -> identical output with
// fewer underlying computations, every input in the key (no stale data), the
// entry cap + LRU eviction, and the XSS/CSS guards intact on hits and misses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { escapeHtml } = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = escapeHtml;
window.escapeAttribute = escapeHtml;

// The derived-row helper calls the avatar initials function as a loose global;
// make it countable so "fewer computations" is measured directly.
let initialsCalls = 0;
let initialsModel = (name) =>
    String(name).trim().replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?';
globalThis.getAvatarInitials = (name) => {
    initialsCalls += 1;
    return initialsModel(name);
};

const {
  MEMBER_RENDER_CACHE_CAP,
  memberRowCache,
  memoDerive,
  normalizePresenceStatus,
  safeMemberRow,
  clearMemberRenderCaches,
} = await import('../../src/js/ui/member-render-safety.js');

function clearCaches() {
    clearMemberRenderCaches();
    initialsCalls = 0;
    initialsModel = (name) =>
        String(name).trim().replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?';
}

test('memoDerive computes on misses, returns identical output on hits, and evicts LRU', () => {
    const cache = new Map();
    let computes = 0;
    const compute = (k) => { computes += 1; return `v:${k}`; };

    assert.equal(memoDerive(cache, 3, 'a', () => compute('a')), 'v:a');
    assert.equal(memoDerive(cache, 3, 'b', () => compute('b')), 'v:b');
    assert.equal(computes, 2, 'each distinct key computes once');

    for (let i = 0; i < 10; i += 1) {
        assert.equal(memoDerive(cache, 3, 'a', () => compute('a')), 'v:a');
    }
    assert.equal(computes, 2, 'no recomputation on memo hits');

    // Refresh 'a' (MRU), overflow with 'c'/'d': 'b' is now LRU and evicted.
    memoDerive(cache, 3, 'a', () => compute('a'));
    memoDerive(cache, 3, 'c', () => compute('c'));
    memoDerive(cache, 3, 'd', () => compute('d'));
    assert.equal(cache.size, 3, 'entry cap enforced');
    assert.equal(cache.has('b'), false, 'least-recently-used entry evicted');
    assert.equal(cache.has('a'), true, 'recently used entry retained');
    assert.equal(cache.has('d'), true, 'newest entry retained');
});

test('memoized rows return identical output with fewer computations', () => {
    clearCaches();

    const first = safeMemberRow('Ada Lovelace', 'online', '#5865f2');
    assert.deepEqual(first, {
        presenceClass: 'online', initials: 'AD', name: 'Ada Lovelace', avatarColor: '#5865f2',
    });
    assert.equal(initialsCalls, 1, 'row derived once on a miss');
    for (let i = 0; i < 25; i += 1) {
        assert.deepEqual(safeMemberRow('Ada Lovelace', 'online', '#5865f2'), first,
            'identical output on memo hits');
    }
    assert.equal(initialsCalls, 1, '25 repeated rows cause zero re-derivations');
    assert.equal(memberRowCache.size, 1);

    // A whole roster of repeated rows: 300 row-builds over 10 distinct names
    // derive initials only 10 times, not 300.
    clearCaches();
    const names = Array.from({ length: 10 }, (_, i) => `member ${i}`);
    for (let i = 0; i < 300; i += 1) safeMemberRow(names[i % names.length], 'online', '#5865f2');
    assert.equal(initialsCalls, 10, 'one derivation per distinct value, not per row');
    assert.equal(memberRowCache.size, 10);

    // Cached rows are immutable, so a caller cannot create stale/mutated data.
    assert.equal(Object.isFrozen(first), true);
});

test('keys include every input: no stale data after an input changes', () => {
    clearCaches();

    const base = safeMemberRow('Ada', 'online', '#5865f2');
    assert.equal(base.presenceClass, 'online');

    // Each input is part of the key.
    assert.notEqual(safeMemberRow('Bob', 'online', '#5865f2').name, base.name, 'name in key');
    assert.equal(safeMemberRow('Ada', 'offline', '#5865f2').presenceClass, 'offline',
        'presence in key');
    assert.notEqual(safeMemberRow('Ada', 'online', '#123456').avatarColor, base.avatarColor,
        'raw colour in key');

    // Interleaved different inputs do not poison a previously cached row.
    assert.equal(safeMemberRow('Bob', 'offline', '#123456').name, 'Bob');
    assert.deepEqual(safeMemberRow('Ada', 'online', '#5865f2'), base,
        'original row is intact after interleaved inputs');

    // Presence value type is in the key: a crafted object whose toString()
    // yields a valid token must not collide with the genuine string token.
    const forged = { toString: () => 'online' };
    assert.equal(normalizePresenceStatus(forged), 'offline', 'whitelist rejects a non-string');
    assert.equal(safeMemberRow('Ada', forged, '#5865f2').presenceClass, 'offline',
        'crafted object cannot borrow the string token cache entry');
    assert.equal(safeMemberRow('Ada', 'online', '#5865f2').presenceClass, 'online',
        'genuine string token still resolves correctly after the crafted input');
});

test('the row cache is bounded: overflow evicts the least-recently-used row', () => {
    clearCaches();
    assert.ok(MEMBER_RENDER_CACHE_CAP > 0);

    for (let i = 0; i < MEMBER_RENDER_CACHE_CAP + 5; i += 1) {
        safeMemberRow(`member-${i}`, i % 2 ? 'online' : 'offline', '#5865f2');
    }
    assert.equal(memberRowCache.size, MEMBER_RENDER_CACHE_CAP, 'cap enforced on the row cache');

    clearCaches();
    safeMemberRow('evict-me', 'online', '#5865f2');
    for (let i = 0; i < MEMBER_RENDER_CACHE_CAP; i += 1) {
        safeMemberRow(`member-${i}`, 'online', '#5865f2');
    }
    assert.equal(memberRowCache.size, MEMBER_RENDER_CACHE_CAP);
    const beforeRecompute = initialsCalls;
    safeMemberRow('evict-me', 'online', '#5865f2');
    assert.ok(initialsCalls > beforeRecompute, 'evicted oldest row was recomputed');
    const newest = `member-${MEMBER_RENDER_CACHE_CAP - 1}`;
    const beforeHit = initialsCalls;
    safeMemberRow(newest, 'online', '#5865f2');
    assert.equal(initialsCalls, beforeHit, 'newest row is still a memo hit');
});

test('XSS / CSS guards still run on misses and are preserved on memo hits', () => {
    clearCaches();

    // A hostile name is escaped before caching and stays escaped on a hit.
    const hostileName = '"><script>alert(1)</script>';
    const hostileRow = safeMemberRow(hostileName, 'online', '#5865f2');
    assert.equal(hostileRow.name, '&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    assert.doesNotMatch(hostileRow.name, /[<>"']/);
    assert.deepEqual(safeMemberRow(hostileName, 'online', '#5865f2'), hostileRow,
        'cached row stays escaped');

    // A hostile initials helper result is escaped before being stored.
    initialsModel = () => '<img src=x onerror=alert(1)>';
    const initialsRow = safeMemberRow('mallory', 'online', '#5865f2');
    assert.equal(initialsRow.initials, '&lt;img src=x onerror=alert(1)&gt;');
    assert.doesNotMatch(initialsRow.initials, /[<>"']/);
    assert.deepEqual(safeMemberRow('mallory', 'online', '#5865f2'), initialsRow);

    // Presence whitelist turns an attribute-breakout payload into a safe class.
    const attack = 'online" style="background:url(javascript:alert(1))';
    assert.equal(normalizePresenceStatus(attack), 'offline');
    assert.equal(safeMemberRow('x', attack, '#5865f2').presenceClass, 'offline');
    assert.equal(safeMemberRow('x', attack, '#5865f2').presenceClass, 'offline',
        'cached rejection stays safe');

    // CSS-colour allowlist rejects executable values on miss and hit; benign
    // colours are not weakened.
    for (const bad of ['url(javascript:alert(1))', 'red; background:url(x)', 'expression(alert(1))']) {
        assert.equal(safeMemberRow('x', 'online', bad).avatarColor, '#6b7280', `rejects ${bad}`);
        assert.equal(safeMemberRow('x', 'online', bad).avatarColor, '#6b7280',
            'cached rejection stays sanitized');
    }
    assert.equal(safeMemberRow('x', 'online', '#5865f2').avatarColor, '#5865f2');
    assert.equal(safeMemberRow('x', 'online', 'rgba(1, 2, 3, 0.5)').avatarColor,
        'rgba(1, 2, 3, 0.5)');
});
