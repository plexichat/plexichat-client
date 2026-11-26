// Perf + correctness regression for the shared suite search index.
// filterByText() (launcher / domain apps / artifacts pane) used to rebuild the
// lowercased haystack of every item on every keystroke, even though that text
// never depends on the query. These tests pin the bounded per-item LRU memo in
// suite/shared/search.js: identical output with far fewer rebuilds, every
// input in the entry (no stale results after an edit), the entry cap + LRU
// eviction, and byte-for-byte parity with the old unmemoized logic.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  SEARCH_INDEX_CACHE_CAP,
  searchIndexCache,
  searchIndexComputes,
  haystackFor,
  clearSearchIndexCache,
  filterByText,
} = await import('../../src/js/suite/shared/search.js');

// ---- Reference implementations of the pre-memo behaviour -----------------

let naiveBuilds = 0;

function naiveHaystack(item, fields) {
  return typeof fields === 'function'
    ? fields(item)
    : fields.map((field) => item?.[field]).join(' ');
}

function naiveFilterByText(items, query, fields) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return items;
  return (items || []).filter((item) => {
    naiveBuilds += 1; // one index (haystack lowercase) build per item per query
    return String(naiveHaystack(item, fields) || '').toLowerCase().includes(needle);
  });
}

const WORDS = ['alpha', 'beta', 'gamma', 'omega', 'plexichat', 'suite'];
function makeItems(n = 120) {
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    title: `Document ${i} ${WORDS[i % WORDS.length]}`,
    description: `Long body for document number ${i} `.repeat(4),
    item_type: WORDS[(i * 3) % WORDS.length],
  }));
}
const ARRAY_FIELDS = ['title', 'description', 'item_type'];
const FN_FIELDS = (item) => `${item.title} ${item.item_type}`;
const QUERIES = Array.from({ length: 24 }, (_, i) => WORDS[i % WORDS.length]);

// ---- Tests ----------------------------------------------------------------

test('haystackFor builds on misses, reuses on hits, and evicts LRU at the cap', () => {
  clearSearchIndexCache();
  assert.ok(SEARCH_INDEX_CACHE_CAP > 0);

  const a = { t: 'Alpha' };
  const b = { t: 'Beta' };
  const fields = ['t'];
  assert.equal(haystackFor(a, fields), 'alpha');
  assert.equal(searchIndexComputes.count, 1, 'first distinct item builds once');
  for (let i = 0; i < 50; i += 1) assert.equal(haystackFor(a, fields), 'alpha');
  assert.equal(searchIndexComputes.count, 1, '50 repeated lookups cause zero rebuilds');

  // Insert 'b', then refresh 'a' so the order is [b, a] and 'b' is the LRU.
  haystackFor(b, fields);
  haystackFor(a, fields);
  assert.equal(searchIndexComputes.count, 2);
  // CAP-1 new items fills to the cap and evicts exactly one entry (the LRU).
  for (let i = 0; i < SEARCH_INDEX_CACHE_CAP - 1; i += 1) {
    haystackFor({ t: `text-${i}` }, fields);
  }
  assert.equal(searchIndexCache.size, SEARCH_INDEX_CACHE_CAP, 'entry cap enforced');
  assert.equal(searchIndexCache.has(a), true, 'recently used entry retained');
  assert.equal(searchIndexCache.has(b), false, 'least-recently-used entry evicted');

  // The evicted item is rebuilt; the retained one still hits.
  const before = searchIndexComputes.count;
  assert.equal(haystackFor(b, fields), 'beta');
  assert.equal(searchIndexComputes.count, before + 1, 'evicted entry rebuilt');
});

test('String(raw || "") normalization is preserved exactly for haystack functions', () => {
  clearSearchIndexCache();
  const fn = (item) => item.v;
  // Falsy raw values must normalize to '' exactly as the original did.
  for (const raw of [null, undefined, 0, false, NaN, '']) {
    const item = { v: raw };
    assert.equal(haystackFor(item, fn), '');
    assert.equal(haystackFor(item, fn), '', 'cached normalization stays identical');
  }
  assert.equal(haystackFor({ v: 'MiXeD Case' }, fn), 'mixed case');
  assert.equal(haystackFor({ v: 12345 }, fn), '12345');
  // Array fields join values to a string before normalizing (0 -> '0').
  assert.equal(haystackFor({ v: 0 }, ['v']), '0');
});

test('filterByText output is byte-for-byte identical to the unmemoized logic', () => {
  clearSearchIndexCache();
  const items = makeItems();
  for (const fields of [ARRAY_FIELDS, FN_FIELDS]) {
    for (const query of ['', '   ', 'ALPHA', 'document 7', 'zzz', '  Suite  ', 'number 3']) {
      const expected = naiveFilterByText(items, query, fields);
      const actual = filterByText(items, query, fields);
      assert.deepEqual(actual, expected, `parity for query=${JSON.stringify(query)}`);
      if (!String(query || '').trim()) assert.equal(actual, items, 'empty query returns the input array');
    }
  }
  // Unusual items (null / primitives / sparse fields) behave identically.
  const odd = [null, undefined, {}, { title: 42, description: false }, 'a string', 7];
  for (const query of ['a', '42', 'string']) {
    clearSearchIndexCache();
    assert.deepEqual(filterByText(odd, query, ARRAY_FIELDS), naiveFilterByText(odd, query, ARRAY_FIELDS));
  }
});

test('repeated queries rebuild zero haystacks after warm-up (before/after measurement)', (t) => {
  const items = makeItems(300);
  const queries = QUERIES.concat(QUERIES); // 48 queries

  // BEFORE: unmemoized reference rebuilds one haystack per item per query.
  naiveBuilds = 0;
  for (const q of queries) naiveFilterByText(items, q, ARRAY_FIELDS);
  const beforeFilter = naiveBuilds;

  // AFTER: bounded memo - one build per distinct item, then pure hits.
  clearSearchIndexCache();
  for (const q of queries) filterByText(items, q, ARRAY_FIELDS);
  const afterFilter = searchIndexComputes.count;
  filterByText(items, queries[0], ARRAY_FIELDS); // extra identical query
  assert.equal(searchIndexComputes.count, afterFilter, 'an extra identical query costs zero builds');

  t.diagnostic(`filterByText: ${beforeFilter} haystack builds before -> ${afterFilter} after`);
  assert.ok(afterFilter < beforeFilter / 4, 'filterByText builds drop by >4x');
  assert.equal(afterFilter, items.length, 'exactly one build per distinct item haystack');
});

test('fresh field arrays and inline haystack functions still hit the memo', () => {
  // Real call sites build a new array/function literal on every keystroke, so
  // the entry must be keyed by content/raw text rather than object identity.
  const items = makeItems(50);
  clearSearchIndexCache();
  for (const q of QUERIES) {
    filterByText(items, q, ['title', 'description', 'item_type']);
  }
  assert.equal(searchIndexComputes.count, items.length, 'one build per item with a fresh fields array');

  clearSearchIndexCache();
  for (const q of QUERIES) {
    filterByText(items, q, (item) => `${item.title} ${item.item_type}`);
  }
  assert.equal(searchIndexComputes.count, items.length, 'one build per item with a fresh function');
});

test('editing an item invalidates its index entry (no stale results)', () => {
  clearSearchIndexCache();
  const items = makeItems(3);
  assert.deepEqual(filterByText(items, 'Document 1', ARRAY_FIELDS).map((i) => i.id), [1]);

  // Mutate the text in place; the field values change, so the entry misses.
  items[1].title = 'Renamed Gamma Item';
  assert.deepEqual(filterByText(items, 'Document 1', ARRAY_FIELDS).map((i) => i.id), [],
    'the old haystack is no longer matched');
  assert.deepEqual(filterByText(items, 'Gamma Item', ARRAY_FIELDS).map((i) => i.id), [1],
    'the new haystack is matched immediately');

  // Function-fields surface: changed function output also produces a new key.
  const fnItems = [{ title: 'One' }, { title: 'Two' }, { title: 'Three' }];
  let suffix = 'alpha';
  const fn = (item) => `${item.title} ${suffix}`;
  clearSearchIndexCache();
  assert.deepEqual(filterByText(fnItems, suffix, fn), fnItems);
  suffix = 'omega';
  assert.deepEqual(filterByText(fnItems, 'omega', fn), fnItems);
  assert.deepEqual(filterByText(fnItems, 'alpha', fn), [], 'old function output is stale-free');
});

test('clearSearchIndexCache drops entries and resets diagnostics', () => {
  clearSearchIndexCache();
  filterByText(makeItems(5), 'alpha', ARRAY_FIELDS);
  assert.ok(searchIndexCache.size > 0);
  assert.ok(searchIndexComputes.count > 0);
  clearSearchIndexCache();
  assert.equal(searchIndexCache.size, 0);
  assert.equal(searchIndexComputes.count, 0);
});
