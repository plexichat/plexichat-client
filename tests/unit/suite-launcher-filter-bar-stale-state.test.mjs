// Regression: the launcher filter bar used to close over the filter snapshot
// from render time. Two controls changed before a re-render (or a debounced
// owner edit landing after a select change) each emitted
// `{ ...snapshot, patch }`, so the later emission silently reverted the first.
// The bar now keeps the latest emitted state and folds a queued owner edit
// into the next synchronous change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    OWNER_FILTER_DEBOUNCE_MS,
    createFilterState,
    renderFilterBar,
} = await import('../../src/js/suite/launcher/filter-bar.js');

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function mount(filters) {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const bar = renderFilterBar({
        filters,
        collections: [{ id: 'c1', name: 'Work' }],
        onChange: (next) => seen.push(next),
    });
    return { window, bar, seen };
}

test('two synchronous filter changes compose instead of reverting each other', () => {
    const { window, bar, seen } = mount();
    const selects = [...bar.querySelectorAll('select')];
    // Select order: Type, Date, Collection.
    selects[0].value = 'note';
    selects[0].dispatchEvent(new window.Event('change'));
    selects[1].value = 'week';
    selects[1].dispatchEvent(new window.Event('change'));
    assert.equal(seen.length, 2);
    assert.equal(seen[1].type, 'note', 'the earlier type filter survives the later date change');
    assert.equal(seen[1].date, 'week');
});

test('a queued owner edit is folded into the next select change exactly once', async () => {
    const { window, bar, seen } = mount();
    const owner = bar.querySelector('input[type="search"]');
    owner.value = 'ada';
    owner.dispatchEvent(new window.Event('input', { bubbles: true }));
    const type = bar.querySelectorAll('select')[0];
    type.value = 'note';
    type.dispatchEvent(new window.Event('change'));
    await wait(OWNER_FILTER_DEBOUNCE_MS + 60);
    assert.equal(seen.length, 1, 'the queued owner edit does not fire a second, stale emission');
    assert.equal(seen[0].owner, 'ada', 'the typed owner value is not dropped');
    assert.equal(seen[0].type, 'note', 'the select change is not reverted');
});

test('clearing filters drops a queued owner edit instead of resurrecting it', async () => {
    const { window, bar, seen } = mount({ owner: 'zoe', type: 'note' });
    const owner = bar.querySelector('input[type="search"]');
    owner.value = 'ada';
    owner.dispatchEvent(new window.Event('input', { bubbles: true }));
    const clear = bar.querySelector('.plexisuite-filter-clear');
    assert.ok(clear, 'the clear action is offered while filters are active');
    clear.click();
    await wait(OWNER_FILTER_DEBOUNCE_MS + 60);
    assert.equal(seen.length, 1, 'no stale owner emission after the clear');
    assert.deepEqual(seen[0], createFilterState());
});
