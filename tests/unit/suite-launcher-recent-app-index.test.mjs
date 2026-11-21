import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createAppIndex,
    appIndexStats,
    resetAppIndexStats,
} from '../../src/js/suite/launcher/recent-app-index.js';

// Exact mirror of the OLD per-card resolution that used to run in
// renderRecent/renderJumpBackIn: two linear `.find()` scans for the manifest
// (by app id, then artifact type) plus a third scan of state.apps. Counting
// comparisons here is the "before" signal the indexed resolver must beat.
function naiveResolver(apps, manifests) {
    let comparisons = 0;
    return {
        get comparisons() { return comparisons; },
        resolve(item) {
            let manifest = null;
            for (const m of manifests) {
                comparisons += 1;
                if (m.id === item.appId) { manifest = m; break; }
            }
            if (!manifest) {
                for (const m of manifests) {
                    let hit = false;
                    for (const t of m.artifactTypes || []) {
                        comparisons += 1;
                        if (t === item.artifactType) { hit = true; break; }
                    }
                    if (hit) { manifest = m; break; }
                }
            }
            const id = manifest ? manifest.id : undefined;
            let app = null;
            for (const a of apps) {
                comparisons += 1;
                if (a.id === id) { app = a; break; }
            }
            const chosen = app || manifest;
            return { manifestId: manifest?.id ?? null, appId: chosen?.id ?? null };
        },
    };
}

function shape(idx, item) {
    const manifest = idx.manifestFor(item);
    const app = idx.appFor(manifest);
    return { manifestId: manifest?.id ?? null, appId: app?.id ?? null };
}

function dataset(appCount, manifestCount, itemCount) {
    const apps = Array.from({ length: appCount }, (_, i) => ({ id: `app-${i}`, openable: true }));
    const manifests = Array.from({ length: manifestCount }, (_, i) => ({
        id: `m-${i}`,
        artifactTypes: [`type-${i}`, `shared-${i % 5}`],
    }));
    const items = Array.from({ length: itemCount }, (_, i) => {
        const mode = i % 3;
        if (mode === 0) return { appId: `m-${i % manifestCount}`, artifactType: undefined };
        if (mode === 1) return { appId: `no-such-app-${i}`, artifactType: `type-${i % manifestCount}` };
        return { appId: `no-such-app-${i}`, artifactType: `no-such-type-${i}` };
    });
    return { apps, manifests, items };
}

test('indexed resolver produces identical results to the old linear scans', () => {
    const { apps, manifests, items } = dataset(64, 24, 600);
    const naive = naiveResolver(apps, manifests);
    const idx = createAppIndex(apps, manifests);

    for (const item of items) {
        assert.deepEqual(shape(idx, item), naive.resolve(item));
    }
    // Non-vacuous: the sample actually exercised all three resolution paths.
    assert.ok(items.some((i) => i.appId && !i.artifactType));
    assert.ok(items.some((i) => i.artifactType));
});

test('per-result work is O(1) instead of O(apps + manifests)', () => {
    const small = dataset(10, 5, 200);
    const large = dataset(600, 300, 200);

    const beforeSmall = naiveResolver(small.apps, small.manifests);
    for (const item of small.items) beforeSmall.resolve(item);
    const beforeLarge = naiveResolver(large.apps, large.manifests);
    for (const item of large.items) beforeLarge.resolve(item);

    resetAppIndexStats();
    const idxSmall = createAppIndex(small.apps, small.manifests);
    for (const item of small.items) shape(idxSmall, item);
    const smallLookups = appIndexStats.lookups;

    const idxLarge = createAppIndex(large.apps, large.manifests);
    for (const item of large.items) shape(idxLarge, item);
    const largeLookups = appIndexStats.lookups - smallLookups;

    // Indexed cost is fixed at 3 Map.get per item (2 for manifest, 1 for app),
    // independent of catalog size. The old scans grow with the catalogs.
    assert.equal(smallLookups, 200 * 3);
    assert.equal(largeLookups, 200 * 3);
    assert.ok(beforeLarge.comparisons > beforeSmall.comparisons * 10);
    assert.ok(beforeLarge.comparisons > largeLookups * 20);
});

test('first-match-wins, missing keys and prototype-like ids keep `.find()` semantics', () => {
    const apps = [{ id: 'x' }, { id: 'x' }, { id: '__proto__' }];
    const manifests = [
        { id: 'm', artifactTypes: ['dup'] },
        { id: 'm', artifactTypes: ['dup'] },
        { id: '__proto__', artifactTypes: ['evil'] },
    ];
    const idx = createAppIndex(apps, manifests);
    const naive = naiveResolver(apps, manifests);

    for (const item of [
        { appId: 'm' },
        { appId: 'nope', artifactType: 'dup' },
        { appId: '__proto__' },
        { appId: 'nope', artifactType: 'evil' },
        { appId: 'nope', artifactType: 'nope' },
    ]) {
        assert.deepEqual(shape(idx, item), naive.resolve(item));
    }
    assert.equal(idx.appFor(null), null);
});

test('indexes are rebuilt per render so catalog changes are never stale', () => {
    const items = [{ appId: 'shared-id' }];
    // An app whose id matches the manifest id is the "openable" record.
    const first = createAppIndex(
        [{ id: 'shared-id', label: 'A' }],
        [{ id: 'shared-id', artifactTypes: [] }],
    );
    assert.equal(shape(first, items[0]).appId, 'shared-id');
    assert.equal(first.appFor(first.manifestFor(items[0])).label, 'A');

    const second = createAppIndex(
        [{ id: 'shared-id', label: 'B' }],
        [{ id: 'shared-id', artifactTypes: [] }],
    );
    assert.equal(second.appFor(second.manifestFor(items[0])).label, 'B');
    assert.ok(appIndexStats.builds >= 2);
});
