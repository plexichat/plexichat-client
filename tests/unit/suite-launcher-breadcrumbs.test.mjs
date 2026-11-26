import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.document = window.document;

const { collectionPath, renderCollectionBreadcrumb } = await import('../../src/js/suite/launcher/breadcrumbs.js');

test('collectionPath walks nested parents and guards cycles', () => {
    const collections = [
        { id: 'a', name: 'Root' },
        { id: 'b', name: 'Child', parent_id: 'a' },
        { id: 'c', name: 'Grandchild', parentId: 'b' },
        { id: 'x', name: 'Cycle', parent_id: 'y' },
        { id: 'y', name: 'Cycle 2', parent_id: 'x' },
    ];
    assert.deepEqual(collectionPath(collections, 'c'), [
        { id: 'a', name: 'Root' },
        { id: 'b', name: 'Child' },
        { id: 'c', name: 'Grandchild' },
    ]);
    assert.deepEqual(collectionPath(collections, 'x').map((c) => c.id), ['y', 'x']);
    assert.deepEqual(collectionPath(collections, null), []);
    assert.deepEqual(collectionPath(null, 'a'), []);
});

test('renderCollectionBreadcrumb marks the current crumb and wires ancestors', () => {
    const seen = [];
    const nav = renderCollectionBreadcrumb([
        { id: 'a', name: 'Root' },
        { id: 'b', name: 'Child' },
    ], (id) => seen.push(id));
    assert.equal(nav.getAttribute('aria-label'), 'Collection location');
    const crumbs = [...nav.querySelectorAll('.plexisuite-crumb')];
    assert.equal(crumbs.length, 2);
    assert.equal(crumbs[1].getAttribute('aria-current'), 'page');
    crumbs[0].click();
    assert.deepEqual(seen, ['a']);
});
