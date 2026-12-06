import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    PRESET_LIMIT,
    normalizePreset,
    createFilterPresetStore,
    predicateForFilters,
    combinePredicates,
    filterItemsByPredicates,
    renderPresetBar,
} = await import('../../src/js/suite/launcher/filter-presets.js');

test('normalizePreset coerces name, id and filter fields', () => {
    const preset = normalizePreset({
        name: '  Mine  ',
        filters: { owner: 'ada', date: 'bogus', pinned: 'yes', type: 'file' },
    });
    assert.equal(preset.name, 'Mine');
    assert.equal(preset.id, 'mine');
    assert.deepEqual(preset.filters, {
        owner: 'ada', type: 'file', date: 'any', collection: '', pinned: true,
    });
    assert.equal(normalizePreset({}).name, 'Untitled filter');
});

function memoryStore(limit) {
    const map = new Map();
    return {
        map,
        store: createFilterPresetStore({
            read: (app) => map.get(app) || '[]',
            write: (app, value) => map.set(app, value),
            appId: 'plexistash',
            limit,
        }),
    };
}

test('preset store saves, lists, replaces by name and removes', () => {
    const { store } = memoryStore();
    assert.deepEqual(store.list(), []);
    store.save('Recent files', { type: 'file', date: 'week' });
    store.save('Only pinned', { pinned: true });
    assert.deepEqual(store.list().map((p) => p.name), ['Recent files', 'Only pinned']);
    assert.equal(store.get('recent-files').filters.type, 'file');

    // Saving the same name updates in place instead of duplicating.
    store.save('Recent files', { type: 'note' });
    const list = store.list();
    assert.equal(list.length, 2);
    assert.equal(list.find((p) => p.name === 'Recent files').filters.type, 'note');

    store.remove('only-pinned');
    assert.deepEqual(store.list().map((p) => p.name), ['Recent files']);
    assert.equal(store.get('only-pinned'), null);
});

test('preset store honours the limit and survives corrupt reads', () => {
    const small = memoryStore(2);
    for (let i = 0; i < 5; i += 1) small.store.save(`Preset ${i}`, {});
    assert.equal(small.store.list().length, 2);
    assert.equal(PRESET_LIMIT, 12);

    const map = new Map([['plexistash', '{not json']]);
    const broken = createFilterPresetStore({
        read: (app) => map.get(app),
        write: () => {},
    });
    assert.deepEqual(broken.list(), []);
});

test('predicateForFilters matches owner/type/collection/pinned/date together', () => {
    const now = Date.UTC(2026, 0, 10);
    const day = 24 * 60 * 60 * 1000;
    const predicate = predicateForFilters({
        owner: 'ada', type: 'file', collection: 'col-1', pinned: true, date: 'week',
    }, now);
    assert.equal(predicate({
        owner_id: 'ada', item_type: 'file', collection_id: 'col-1', pinned: true,
        updated_at: now - day,
    }), true);
    assert.equal(predicate({
        owner_id: 'bob', item_type: 'file', collection_id: 'col-1', pinned: true,
        updated_at: now - day,
    }), false, 'owner mismatch');
    assert.equal(predicate({
        owner_id: 'ada', item_type: 'note', collection_id: 'col-1', pinned: true,
        updated_at: now - day,
    }), false, 'type mismatch');
    assert.equal(predicate({
        owner_id: 'ada', item_type: 'file', collection_id: 'col-2', pinned: true,
        updated_at: now - day,
    }), false, 'collection mismatch');
    assert.equal(predicate({
        owner_id: 'ada', item_type: 'file', collection_id: 'col-1', pinned: false,
        updated_at: now - day,
    }), false, 'pinned mismatch');
    assert.equal(predicate({
        owner_id: 'ada', item_type: 'file', collection_id: 'col-1', pinned: true,
        updated_at: now - 40 * day,
    }), false, 'date outside window');
});

test('combinePredicates ANDs inputs and ignores non-functions', () => {
    const both = combinePredicates([
        (item) => item.a,
        null,
        (item) => item.b,
        'nope',
    ]);
    assert.equal(both({ a: true, b: true }), true);
    assert.equal(both({ a: true, b: false }), false);
    assert.equal(combinePredicates([])({}), true);

    const items = [
        { id: 1, a: true, b: true },
        { id: 2, a: true, b: false },
        { id: 3, a: false, b: true },
    ];
    assert.deepEqual(
        filterItemsByPredicates(items, [(i) => i.a, (i) => i.b]).map((i) => i.id),
        [1],
    );
});

test('renderPresetBar wires apply/save/delete with accessible controls', () => {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const bar = renderPresetBar({
        presets: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }],
        activeId: 'a',
        onApply: (id) => seen.push(['apply', id]),
        onSave: (name) => seen.push(['save', name]),
        onDelete: (id) => seen.push(['delete', id]),
    });
    assert.equal(bar.getAttribute('role'), 'group');
    const select = bar.querySelector('select');
    assert.equal(select.options.length, 3);
    assert.equal(select.value, 'a');
    select.value = 'b';
    select.dispatchEvent(new window.Event('change'));
    bar.querySelector('.plexisuite-preset-name').value = 'Fresh';
    bar.querySelectorAll('button')[0].click();
    bar.querySelectorAll('button')[1].click();
    assert.deepEqual(seen, [['apply', 'b'], ['save', 'Fresh'], ['delete', 'a']]);
});
