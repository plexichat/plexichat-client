import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const mod = await import('../../src/js/suite/launcher/filter-bar.js');
const {
    activeFilterCount,
    createFilterState,
    renderFilterBar,
} = mod;

test('activeFilterCount counts each active predicate', () => {
    assert.equal(typeof activeFilterCount, 'function');
    assert.equal(activeFilterCount(createFilterState()), 0);
    assert.equal(activeFilterCount({ owner: 'a' }), 1);
    assert.equal(activeFilterCount({ owner: 'a', pinned: true, date: 'week' }), 3);
});

test('renderFilterBar surfaces an active-filter indicator and a clear control', () => {
    const window = new Window();
    globalThis.document = window.document;
    const bar = renderFilterBar({
        filters: { owner: 'a', type: 'note' },
        onChange: () => {},
    });
    assert.equal(bar.textContent.includes('2 filters active'), true);
    assert.equal(bar.textContent.includes('Clear filters'), true);
    assert.equal(bar.querySelectorAll('button').length >= 1, true);
});

test('clear control resets every filter through onChange', () => {
    const window = new Window();
    globalThis.document = window.document;
    let emitted;
    const bar = renderFilterBar({
        filters: { owner: 'a', pinned: true },
        onChange: (f) => { emitted = f; },
    });
    const clear = [...bar.querySelectorAll('button')]
        .find((b) => b.textContent.includes('Clear filters'));
    assert.equal(Boolean(clear), true);
    clear.dispatchEvent(new window.Event('click'));
    assert.equal(Boolean(emitted), true);
    assert.equal(emitted.owner === '' && emitted.pinned === false, true);
});
