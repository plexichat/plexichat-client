// Perf regression: the launcher's per-render app index no longer eagerly
// materialises all three catalog maps.
//
// Before: createAppIndex() built manifestById, manifestByType and appById on
// every call. renderUniversalHome() runs renderJumpBackIn(), three
// renderFeedItems() calls and renderRecent() — five index builds. With an
// empty catalog (fresh account / offline fallback) four of those indexes are
// thrown away without a single lookup, and each feed card only ever needs the
// app-by-id map, so two of the three maps were wasted on every feed render.
//
// After: each map is built on first use and shared for the life of the index.
// The counter below observes exactly how many maps were built, so before/after
// is a deterministic number rather than a timing flake. No lookup result or
// map is cached between createAppIndex() calls, so catalog changes (server
// overlays, account switches) can never be served stale data.

import test from 'node:test';
import assert from 'node:assert/strict';

import {
    createAppIndex,
    appIndexStats,
    resetAppIndexStats,
} from '../../src/js/suite/launcher/recent-app-index.js';

const MANIFESTS = [
    { id: 'plexichat', label: 'Chat', artifactTypes: [] },
    { id: 'plexiscribe', label: 'Scribe', artifactTypes: ['plexiscribe'] },
    { id: 'plexiboard', label: 'Board', artifactTypes: ['whiteboard'] },
];
const APPS = [
    { id: 'plexichat', availability: 'available' },
    { id: 'plexiscribe', availability: 'available' },
];

/** Number of maps the old eager implementation built per createAppIndex call. */
const EAGER_MAPS_PER_INDEX = 3;

test('creating an index builds zero maps until a lookup actually needs one', () => {
    resetAppIndexStats();
    const index = createAppIndex(APPS, MANIFESTS);

    assert.ok(appIndexStats.builds === 1, 'one index was created');
    assert.ok(appIndexStats.mapBuilds === 0,
        `created index eagerly built ${appIndexStats.mapBuilds} maps`);
    assert.ok(appIndexStats.mapBuilds < EAGER_MAPS_PER_INDEX,
        'lazy construction beats the old eager three-map build');
    assert.ok(typeof index.manifestFor === 'function');
    assert.ok(typeof index.appFor === 'function');
});

test('feed-style resolution materialises only the app-by-id map', () => {
    resetAppIndexStats();
    const index = createAppIndex(APPS, MANIFESTS);

    const manifest = index.manifestFor({ appId: 'plexiscribe' });
    assert.ok(manifest === MANIFESTS[1], 'by-id manifest lookup still resolves');
    const app = index.appFor(manifest);
    assert.ok(app === APPS[1], 'openable app still resolves');

    assert.ok(appIndexStats.mapBuilds === 2,
        `feed+manifest render built ${appIndexStats.mapBuilds} maps (expected 2)`);
    assert.ok(appIndexStats.mapBuilds < EAGER_MAPS_PER_INDEX,
        'two of the three eager maps are no longer built');
});

test('a feed index that only calls appFor builds exactly one map', () => {
    resetAppIndexStats();
    const index = createAppIndex(APPS, MANIFESTS);

    const resolved = index.appFor(MANIFESTS[2]);
    assert.ok(resolved === MANIFESTS[2], 'missing app falls back to the manifest');
    assert.ok(appIndexStats.mapBuilds === 1,
        `app-only render built ${appIndexStats.mapBuilds} maps (expected 1)`);
    assert.ok(appIndexStats.mapBuilds < EAGER_MAPS_PER_INDEX);
});

test('repeat lookups reuse maps and keep first-match-wins / hostile-key semantics', () => {
    resetAppIndexStats();
    const catalog = [
        { id: '__proto__', label: 'first', artifactTypes: ['evil', 'dup'] },
        { id: '__proto__', label: 'second', artifactTypes: ['evil'] },
    ];
    const index = createAppIndex(catalog, catalog);

    assert.ok(index.manifestFor({ appId: '__proto__' }).label === 'first');
    assert.ok(index.manifestFor({ appId: 'missing', artifactType: 'evil' }).label === 'first');
    assert.ok(index.appFor(catalog[0]) === catalog[0]);
    assert.ok(index.manifestFor({ appId: 'missing', artifactType: 'missing' }) === null);
    assert.ok(appIndexStats.mapBuilds === EAGER_MAPS_PER_INDEX,
        'a full render eventually builds all three maps');

    const builtAfterFullUse = appIndexStats.mapBuilds;
    index.manifestFor({ appId: '__proto__' });
    index.appFor(catalog[1]);
    assert.ok(appIndexStats.mapBuilds === builtAfterFullUse,
        'repeat lookups do not rebuild any map');
});

test('indexes stay per-render fresh: a changed catalog is never served stale', () => {
    resetAppIndexStats();
    const first = createAppIndex([{ id: 'x', label: 'A' }], [{ id: 'x', artifactTypes: [] }]);
    const second = createAppIndex([{ id: 'x', label: 'B' }], [{ id: 'x', artifactTypes: [] }]);

    assert.ok(first.appFor(first.manifestFor({ appId: 'x' })).label === 'A');
    assert.ok(second.appFor(second.manifestFor({ appId: 'x' })).label === 'B');
    assert.ok(appIndexStats.builds === 2);
});
