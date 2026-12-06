import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    DATE_OPTIONS,
    FILTER_FIELDS,
    createFilterState,
    getFilters,
    hasActiveFilters,
    matchesFilters,
    normalizeFilters,
    renderFilterBar,
    setFilters,
} = await import('../../src/js/suite/launcher/filter-bar.js');

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

test('filter state defaults, bounds and active detection', () => {
    assert.deepEqual(Object.keys(createFilterState()).sort(), [...FILTER_FIELDS].sort());
    assert.equal(hasActiveFilters(createFilterState()), false);
    assert.equal(hasActiveFilters({ pinned: true }), true);
    assert.equal(normalizeFilters({ date: 'century' }).date, 'any');
    assert.deepEqual(DATE_OPTIONS, ['any', 'today', 'week', 'month']);
});

test('matchesFilters applies owner/type/collection/pinned/date together', () => {
    const item = {
        owner_id: 'alice', item_type: 'note', collection_id: 'c1', pinned: true,
        updated_at: NOW - 1000,
    };
    const base = createFilterState();
    assert.equal(matchesFilters(item, base, NOW), true);
    assert.equal(matchesFilters(item, { owner: 'ali' }, NOW), true);
    assert.equal(matchesFilters(item, { owner: 'bob' }, NOW), false);
    assert.equal(matchesFilters(item, { type: 'NOTE' }, NOW), true);
    assert.equal(matchesFilters(item, { type: 'file' }, NOW), false);
    assert.equal(matchesFilters(item, { collection: 'c1' }, NOW), true);
    assert.equal(matchesFilters(item, { collection: 'c2' }, NOW), false);
    assert.equal(matchesFilters(item, { pinned: true }, NOW), true);
    assert.equal(matchesFilters({ ...item, pinned: false }, { pinned: true }, NOW), false);
    assert.equal(matchesFilters(item, { date: 'today' }, NOW), true);
    assert.equal(matchesFilters(item, { date: 'week' }, NOW), true);
    assert.equal(matchesFilters(item, { date: 'today' }, NOW + 2 * DAY), false);
    assert.equal(matchesFilters(item, { date: 'week' }, NOW + 30 * DAY), false);
    assert.equal(matchesFilters(null, base, NOW), false);
});

test('filter state is stored per app', () => {
    setFilters('plexistash', { owner: 'zoe', date: 'bogus' });
    assert.equal(getFilters('plexistash').owner, 'zoe');
    assert.equal(getFilters('plexistash').date, 'any');
    assert.equal(getFilters('plexisum').owner, '');
});

test('renderFilterBar exposes all five controls and emits normalized state', () => {
    const window = new Window();
    globalThis.document = window.document;
    let latest;
    const bar = renderFilterBar({
        filters: { owner: 'a', type: 'note', date: 'week', collection: 'c1', pinned: true },
        collections: [{ id: 'c1', name: 'Work' }],
        onChange: (f) => { latest = f; },
    });
    assert.equal(bar.getAttribute('aria-label'), 'Filter items');
    const fields = [...bar.querySelectorAll('.plexisuite-filter-field')];
    assert.equal(fields.length, 5);
    const checkbox = bar.querySelector('input[type=checkbox]');
    assert.equal(checkbox.checked, true);
    checkbox.checked = false;
    checkbox.dispatchEvent(new window.Event('change'));
    assert.equal(latest.pinned, false);
    assert.equal(latest.owner, 'a');
    assert.equal(latest.date, 'week');

    const selects = [...bar.querySelectorAll('select')];
    assert.equal(selects.length, 3);
    const collectionSelect = selects[2];
    collectionSelect.value = 'c1';
    collectionSelect.dispatchEvent(new window.Event('change'));
    assert.equal(latest.collection, 'c1');
});
