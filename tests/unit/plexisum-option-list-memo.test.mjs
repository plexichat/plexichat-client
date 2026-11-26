// The PlexiSum filter/sort panels rebuild the same filter-operator <option>
// list on every panel render in two different modules. These tests pin the
// bounded memoization: same input -> same markup with fewer derivations, every
// input is in the key so a change never returns stale markup, the entry cap /
// LRU eviction hold, the canonical escaper still runs on misses (and the
// cached markup served on hits stays escaped), and the memoized output is
// byte-identical to the inline builder it replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    FILTER_OPERATORS,
    OPTION_LIST_CACHE_CAP,
    optionListCache,
    optionListComputes,
    buildOptionsHtml,
    filterOperatorOptionsHtml,
} from '../../src/js/suite/apps/plexisum/workspace/helpers.js';

function clearCaches() {
    optionListCache.clear();
    optionListComputes.count = 0;
}

const OPS = () => FILTER_OPERATORS.map((o) => ({ value: o.value, label: o.label }));

// The exact inline expression the two panels used before the memo.
const legacyInline = () => FILTER_OPERATORS
    .map((o) => `<option value="${o.value}">${o.label}</option>`)
    .join('');

test('filter-operator options are byte-identical to the legacy inline builder', () => {
    clearCaches();
    assert.equal(filterOperatorOptionsHtml(), legacyInline());
    // panels-views.js and panels-data.js both render with no selected option.
    assert.match(filterOperatorOptionsHtml(), /<option value="eq">equals<\/option>/);
    assert.match(filterOperatorOptionsHtml(), /<option value="is_not_empty">is not empty<\/option>/);
});

test('memoizes: identical output with fewer derivations', () => {
    clearCaches();
    const items = OPS();
    const first = buildOptionsHtml(items);
    const afterFirst = optionListComputes.count;
    assert.ok(afterFirst > 0, 'the initial render performs a derivation');

    for (let i = 0; i < 50; i += 1) {
        assert.equal(buildOptionsHtml(items), first, 'identical output on every memo hit');
    }
    assert.equal(
        optionListComputes.count, afterFirst,
        'an unchanged option list is never re-escaped or re-assembled',
    );

    // Callers build fresh descriptor arrays on every render; identical field
    // values must still hit the same entry.
    const fresh = FILTER_OPERATORS.map((o) => ({ value: o.value, label: o.label }));
    assert.equal(buildOptionsHtml(fresh), first);
    assert.equal(optionListComputes.count, afterFirst, 'fresh arrays with the same fields hit');
});

test('memo key includes values, labels, order and selected value', () => {
    clearCaches();
    const items = OPS();
    const original = buildOptionsHtml(items);

    const cases = [
        ['value', [{ value: 'CHANGED', label: 'equals' }]],
        ['label', [{ value: 'eq', label: 'CHANGED' }]],
        ['addition', [...items, { value: 'extra', label: 'extra' }]],
        ['removal', items.slice(1)],
        ['order', [...items].reverse()],
    ];
    for (const [label, input] of cases) {
        assert.notEqual(buildOptionsHtml(input), original, `${label} change must miss and rebuild`);
    }

    // The selected value is part of the key and is reflected in the markup.
    const selected = buildOptionsHtml(items, 'gte');
    assert.notEqual(selected, original, 'selected value change must miss');
    assert.match(selected, /<option value="gte" selected>greater than or equal<\/option>/);
    assert.equal((selected.match(/ selected/g) || []).length, 1, 'exactly one selected option');

    // Returning to the original inputs still resolves to the original markup.
    assert.equal(buildOptionsHtml(OPS()), original);
});

test('escaping guards stay intact on misses AND memo hits', () => {
    clearCaches();
    const items = [
        { value: 'a" onmouseover="alert(1)', label: '<img src=x onerror=alert(1)> & "q" \'a\'' },
    ];
    const build = () => buildOptionsHtml(items);

    const assertSafe = (html) => {
        assert.doesNotMatch(html, /<img/i, 'no raw img tag');
        assert.doesNotMatch(html, /onmouseover="alert/, 'attribute breakout is escaped');
        assert.match(html, /value="a&quot; onmouseover=&quot;alert\(1\)"/);
        assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/, 'event handler stays inside escaped text');
        assert.match(html, /&quot;q&quot;/, 'double quotes escaped');
        assert.match(html, /&#39;a&#39;/, 'single quotes escaped');
    };

    const first = build();
    assertSafe(first); // miss path
    assert.equal(build(), first);
    assertSafe(build()); // hit path returns still-escaped markup
});

test('delimiter-like characters cannot collide in the length-prefixed key', () => {
    clearCaches();
    const a = buildOptionsHtml([{ value: 'x|3:y', label: 'z' }]);
    const b = buildOptionsHtml([{ value: 'x', label: '3:y|z' }]);
    assert.notEqual(a, b);
});

test('the cache is bounded and evicts least-recently-used entries', () => {
    clearCaches();
    const overflow = OPTION_LIST_CACHE_CAP + 5;

    for (let i = 0; i < overflow; i += 1) {
        buildOptionsHtml([{ value: `v-${i}`, label: `L-${i}` }]);
    }
    assert.equal(optionListCache.size, OPTION_LIST_CACHE_CAP, 'entry cap holds');

    const oldest = [{ value: 'v-0', label: 'L-0' }];
    const newest = [{ value: `v-${overflow - 1}`, label: `L-${overflow - 1}` }];
    assert.equal(optionListCache.has(buildOptionsHtmlKey(oldest)), false, 'oldest was evicted');
    assert.equal(optionListCache.has(buildOptionsHtmlKey(newest)), true, 'newest was retained');

    const beforeOldest = optionListComputes.count;
    buildOptionsHtml(oldest);
    assert.ok(optionListComputes.count > beforeOldest, 'evicted list is recomputed, not served stale');
    const beforeNewest = optionListComputes.count;
    buildOptionsHtml(newest);
    assert.equal(optionListComputes.count, beforeNewest, 'newest is still a hit');

    // Recomputing an evicted value is deterministic (no corruption on eviction).
    clearCaches();
    const value = buildOptionsHtml([{ value: 'stable', label: 'stable <label>' }]);
    for (let i = 0; i < overflow; i += 1) {
        buildOptionsHtml([{ value: `f-${i}`, label: `filler-${i}` }]);
    }
    assert.equal(buildOptionsHtml([{ value: 'stable', label: 'stable <label>' }]), value);
});

// Mirror of the module's internal key so the test can inspect cache contents.
function buildOptionsHtmlKey(items, selected = '') {
    const serialized = items.map((item) => [item?.value, item?.label]);
    return [JSON.stringify(serialized), selected]
        .map((part) => String(part == null ? '' : part))
        .map((part) => `${part.length}:${part}`)
        .join('|');
}
