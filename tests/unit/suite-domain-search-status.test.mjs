// Regression: suite domain-home status announced the loaded page count
// ("37 of 37 documents") even when the active search/filter had narrowed
// the rendered list to nothing ("No matching documents"). The status now
// describes the visible, post-filter list. Scalar assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { formatDomainResultStatus } from '../../src/js/suite/launcher/filters.js';

const DOMAIN_VIEW_SRC = readFileSync(
    new URL('../../src/js/suite/launcher/domain-view.js', import.meta.url),
    'utf8',
);

test('unfiltered status keeps the loaded-of-total wording', () => {
    assert.equal(
        formatDomainResultStatus({ visibleCount: 3, loadedCount: 3, total: 10, label: 'item' }),
        '3 of 10 items',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: 1, loadedCount: 1, total: 1, label: 'document' }),
        '1 of 1 document',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: 1, loadedCount: 1, total: 37, label: 'document' }),
        '1 of 37 documents',
    );
    assert.equal(formatDomainResultStatus(), '0 of 0 items');
});

test('filtered status announces the visible count, not the loaded page', () => {
    assert.equal(
        formatDomainResultStatus({ visibleCount: 0, loadedCount: 37, total: 37, label: 'document', filtered: true }),
        'No matching documents (37 total)',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: 2, loadedCount: 37, total: 40, label: 'item', filtered: true }),
        '2 matching items (40 total)',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: 1, loadedCount: 37, total: 40, label: 'workbook', filtered: true }),
        '1 matching workbook (40 total)',
    );
});

test('counts normalize untrusted values and clamp visible to loaded', () => {
    assert.equal(
        formatDomainResultStatus({ visibleCount: '2', loadedCount: '9', total: '9.9', label: 'item', filtered: true }),
        '2 matching items (9 total)',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: 99, loadedCount: 3, total: 3, label: 'item', filtered: true }),
        '3 matching items (3 total)',
    );
    assert.equal(
        formatDomainResultStatus({ visibleCount: -4, loadedCount: 'nope', total: undefined, label: '', filtered: true }),
        'No matching items (0 total)',
    );
});

test('both domain-home status writes route through the visible-count helper', () => {
    assert.match(DOMAIN_VIEW_SRC, /import \{ formatDomainResultStatus \} from '\.\/filters\.js';/);
    // Stash/Sum path mirrors the in-render filter-bar predicate for its count.
    assert.match(DOMAIN_VIEW_SRC, /filteredItems\.filter\(\(item\) => matchesFilters\(item, stashFilters\)\)/);
    assert.doesNotMatch(DOMAIN_VIEW_SRC, /setStatus\(recentStatus, `\$\{items\.length\} of \$\{total\} \$\{label\}/);
    assert.doesNotMatch(DOMAIN_VIEW_SRC, /setStatus\(recentStatus, `\$\{items\.length\} of \$\{total\} document/);
});
