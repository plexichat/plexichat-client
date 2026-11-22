import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    DEFAULT_SORT,
    SORT_OPTIONS,
    normalizeSort,
    renderSortControls,
} = await import('../../src/js/suite/launcher/sort-controls.js');

test('sort options match the sortStashItems contract', () => {
    assert.deepEqual(SORT_OPTIONS.map((o) => o.id), ['modified', 'name', 'size']);
    assert.equal(normalizeSort('name'), 'name');
    assert.equal(normalizeSort('bogus'), DEFAULT_SORT);
    assert.equal(normalizeSort(undefined), 'modified');
});

test('renderSortControls is labeled, preselects, and reports normalized changes', () => {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const wrap = renderSortControls({ sort: 'size', onChange: (value) => seen.push(value), label: 'Order' });
    const select = wrap.querySelector('[data-sort-select]');
    assert.equal(select.value, 'size');
    assert.equal(wrap.querySelector('label').textContent, 'Order');
    assert.equal(wrap.querySelector('label').htmlFor, select.id);

    select.value = 'name';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(seen, ['name']);
    select.value = 'tampered';
    select.dispatchEvent(new window.Event('change'));
    assert.deepEqual(seen, ['name', 'modified']);
});
