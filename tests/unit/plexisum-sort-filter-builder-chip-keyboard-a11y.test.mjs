/**
 * UX-45 regression: the PlexiSum "Sort & filter" builder rendered each applied
 * filter/sort as a chip with an icon-only Remove button. The accessible name
 * was a positional index ("Remove filter 1" / "Remove sort 2") that never said
 * what was being removed, and the click handler called render() which replaces
 * every chip node -- dropping keyboard focus to <body>. Both chips now expose
 * a descriptive accessible name and restore focus to a deterministic target
 * after the re-render.
 *
 * Scalar / attribute-only assertions on raw source bytes; no happy-dom, no
 * DOM construction, no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
    new URL('../../src/js/suite/apps/plexisum/workspace/panels-data.js', import.meta.url),
    'utf8',
);

const FILTER_LABEL =
    "remove.setAttribute('aria-label', `Remove filter ${api.filterDescription(criterion)}`);";
const SORT_LABEL =
    "remove.setAttribute('aria-label', `Remove sort ${columnLabel(sort.column)} ${sort.direction === 'desc' ? 'descending' : 'ascending'}`);";

function chipWindow(forEachMarker) {
    const start = SRC.indexOf(forEachMarker);
    assert.ok(start >= 0, `${forEachMarker} must be present`);
    const end = SRC.indexOf('chip.appendChild(remove);', start);
    assert.ok(end > start, 'chip render window is intact');
    return SRC.slice(start, end);
}

const filterWindow = () => chipWindow('builder.filters.forEach((criterion, index) => {');
const sortWindow = () => chipWindow('builder.sorts.forEach((sort, index) => {');

test('removable filter chip names the concrete filter, not a positional index', () => {
    const win = filterWindow();
    assert.ok(win.includes(FILTER_LABEL), 'button aria-label includes the filter description');
    assert.doesNotMatch(win, /Remove filter \$\{index \+ 1\}/, 'no bare positional name remains');
    assert.ok(win.includes("remove.type = 'button';"), 'chip stays a real focusable button');
    assert.ok(win.includes("chip.textContent = api.filterDescription(criterion);"),
        'accessible name derives from the same description shown on the chip');
});

test('removable sort chip names the concrete column and direction', () => {
    const win = sortWindow();
    assert.ok(win.includes(SORT_LABEL), 'button aria-label includes column and direction');
    assert.doesNotMatch(win, /Remove sort \$\{index \+ 1\}/, 'no bare positional name remains');
    assert.ok(win.includes("remove.type = 'button';"), 'chip stays a real focusable button');
});

test('filter chip removal restores focus to a deterministic target', () => {
    const win = filterWindow();
    assert.ok(win.includes('const focusIndex = Math.min(index, builder.filters.length - 2);'),
        'the neighbour index is computed before mutating the list');
    assert.ok(win.includes("filterList.querySelectorAll('button')[focusIndex]"),
        'focus lands on the adjacent chip Remove button');
    assert.ok(win.includes("filterForm.querySelector('.sf-filter-add')"),
        'Add filter is the fallback when the last chip is gone');
    assert.ok(/\)\.focus\(\);/.test(win), 'focus() is actually invoked after render()');
    assert.ok(win.indexOf('focusIndex') < win.indexOf('builder.filters.splice'),
        'focus target is chosen before removal');
});

test('sort chip removal restores focus to a deterministic target', () => {
    const win = sortWindow();
    assert.ok(win.includes('const focusIndex = Math.min(index, builder.sorts.length - 2);'));
    assert.ok(win.includes("sortList.querySelectorAll('button')[focusIndex]"));
    assert.ok(win.includes("sortForm.querySelector('.sf-sort-add')"));
    assert.ok(/\)\.focus\(\);/.test(win), 'focus() is actually invoked after render()');
});
