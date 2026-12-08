// Scalar regression for the search index field-key hoist.
// filterByText() validates each per-item memo entry with a collision-free key
// derived from the field list (a map + join over every field name). It used to
// derive that key inside the per-item loop even though one pass shares a single
// fields array, so the key was rebuilt once per item per keystroke. The key is
// now derived once per pass and shared by every item in it. Counters, result
// arrays and identity checks only -- no DOM, no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  searchIndexKeyBuilds,
  searchIndexComputes,
  clearSearchIndexCache,
  haystackFor,
  filterByText,
} = await import('../../src/js/suite/shared/search.js');

const FIELDS = ['title', 'description', 'item_type'];
const WORDS = ['alpha', 'beta', 'gamma', 'omega', 'plexichat', 'suite'];
const QUERIES = Array.from({ length: 24 }, (_, i) => WORDS[i % WORDS.length]);

function makeItems(n = 300) {
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    title: `Document ${i} ${WORDS[i % WORDS.length]}`,
    description: `Long body for document number ${i} `.repeat(4),
    item_type: WORDS[(i * 3) % WORDS.length],
  }));
}

function naiveFilterByText(items, query, fields) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return items;
  return items.filter((item) => fields
    .map((field) => item?.[field])
    .join(' ')
    .toLowerCase()
    .includes(needle));
}

test('filterByText derives one field-list key per query, not per item', () => {
  const items = makeItems(300);

  // BEFORE: the old body derived the key on every haystackFor call.
  clearSearchIndexCache();
  for (let i = 0; i < QUERIES.length; i += 1) {
    for (const item of items) haystackFor(item, FIELDS);
  }
  const before = searchIndexKeyBuilds.count;
  assert.equal(before, items.length * QUERIES.length, 'one key per item per query before');

  // AFTER: one key per query for the whole item pass.
  clearSearchIndexCache();
  for (const q of QUERIES) filterByText(items, q, FIELDS);
  const after = searchIndexKeyBuilds.count;
  assert.equal(after, QUERIES.length, 'one key per query after');
  assert.ok(after * 100 <= before, `key builds drop at least 100x (${before} -> ${after})`);
});

test('the hoisted key yields byte-for-byte identical results', () => {
  const items = makeItems(60);
  for (const q of ['', '   ', 'ALPHA', 'document 7', 'zzz', '  Suite  ', 'number 3']) {
    assert.deepEqual(
      filterByText(items, q, FIELDS),
      naiveFilterByText(items, q, FIELDS),
      `parity for query=${JSON.stringify(q)}`,
    );
  }
  const odd = [null, undefined, {}, { title: 42, description: false }, 'a string', 7];
  for (const q of ['a', '42', 'string']) {
    clearSearchIndexCache();
    assert.deepEqual(filterByText(odd, q, FIELDS), naiveFilterByText(odd, q, FIELDS));
  }
});

test('function haystacks and empty queries derive no field-list key', () => {
  clearSearchIndexCache();
  const items = makeItems(20);
  filterByText(items, 'alpha', (item) => `${item.title} ${item.item_type}`);
  assert.equal(searchIndexKeyBuilds.count, 0, 'function fields never build a field-list key');
  filterByText(items, '', FIELDS);
  assert.equal(searchIndexKeyBuilds.count, 0, 'empty query short-circuits before the key');
});

test('the hoist never changes how many haystacks are built', () => {
  clearSearchIndexCache();
  const items = makeItems(120);
  for (const q of QUERIES) filterByText(items, q, FIELDS);
  assert.equal(searchIndexComputes.count, items.length, 'still exactly one build per distinct item');
});
