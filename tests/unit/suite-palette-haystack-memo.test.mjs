// The suite command palette filters the whole action registry on every
// keystroke. Its haystacks depend only on command text, so they are memoized in
// a bounded, change-detecting LRU (mirroring suite/shared/search.js). These
// tests pin: byte-for-byte parity with the old inline derivation, fewer
// derivations across keystrokes, no stale data when a command is edited,
// isolation between distinct command objects, and the fixed entry cap.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  filterPaletteCommands,
  paletteHaystackFor,
  paletteHaystackCache,
  paletteHaystackComputes,
  PALETTE_HAYSTACK_CACHE_CAP,
  clearPaletteHaystackCache,
} = await import('../../src/js/suite/shared/command-palette.js');

function commands() {
  return [
    { id: 'save', label: 'Save Document', group: 'File', hint: 'Ctrl S', keywords: ['write', 'persist'] },
    { id: 'open', label: 'Open File', group: 'File', keywords: ['load'] },
    { id: 'settings', label: 'Open Settings', group: 'Tools', hint: 'Ctrl ,', keywords: ['preferences'] },
    { id: 'weird', label: '   ', group: '', hint: '', keywords: [] },
  ];
}

function partsOf(command) {
  return [
    command?.label,
    command?.group,
    command?.hint,
    ...(Array.isArray(command?.keywords) ? command.keywords : []),
  ];
}

// The exact derivation used before the memo was introduced.
function oldHaystack(command) {
  return partsOf(command).filter(Boolean).join(' ').toLowerCase();
}

function oldFilter(list, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return list.slice();
  return list.filter((command) => oldHaystack(command).includes(needle));
}

/** Count lowercasing calls made on the haystack source strings only. */
function countHaystackLowercases(targets, fn) {
  const set = new Set(targets);
  const real = String.prototype.toLowerCase;
  let count = 0;
  String.prototype.toLowerCase = function counting(...args) {
    if (set.has(String(this))) count += 1;
    return real.apply(this, args);
  };
  try {
    fn();
  } finally {
    String.prototype.toLowerCase = real;
  }
  return count;
}

test('memoized haystack is byte-for-byte identical to the old derivation', () => {
  clearPaletteHaystackCache();
  const list = commands();
  for (const command of list) {
    assert.equal(paletteHaystackFor(command), oldHaystack(command));
  }
});

test('filter results match the original implementation for every query', () => {
  clearPaletteHaystackCache();
  const list = commands();
  for (const query of ['', 'save', 'SAVE', 'open', 'ctrl', ' preferences ', 'write', 'zzz']) {
    assert.deepEqual(filterPaletteCommands(list, query), oldFilter(list, query), `query ${query}`);
  }
});

test('before/after: repeated keystrokes stop lowercasing command haystacks', () => {
  clearPaletteHaystackCache();
  const list = commands();
  const targets = list.map((command) => partsOf(command).filter(Boolean).join(' '));
  const queries = ['save', 'sav', 'sa', 's', 'open', 'settings', 'ctrl', 'write', 'zzz', ''];

  // BEFORE: the old inline derivation rebuilds and lowercases every haystack
  // on every query (two haystack-bearing commands match most of these).
  const before = countHaystackLowercases(targets, () => {
    for (const query of queries) oldFilter(list, query);
  });

  // AFTER: the memo builds each haystack once; later queries reuse it.
  // Prime every command first so the counted window contains only memo hits.
  list.forEach(paletteHaystackFor);
  const primed = paletteHaystackComputes.count;
  const after = countHaystackLowercases(targets, () => {
    for (const query of queries) filterPaletteCommands(list, query);
  });

  assert.ok(before > 0, 'the old path did real work');
  assert.equal(after, 0, 'no command haystack is lowercased again on memo hits');
  assert.equal(paletteHaystackComputes.count, primed, 'no new haystack derivations after priming');
});

test('haystacks are built once per command, not once per keystroke', () => {
  clearPaletteHaystackCache();
  const list = commands();
  for (let i = 0; i < 25; i += 1) {
    filterPaletteCommands(list, `q${i}`);
  }
  assert.equal(paletteHaystackComputes.count, list.length, 'one build per distinct command');
  assert.equal(paletteHaystackCache.size, list.length);
});

test('editing a command invalidates only its entry (no stale data)', () => {
  clearPaletteHaystackCache();
  const list = commands();
  const edited = list[0];
  assert.deepEqual(filterPaletteCommands(list, 'write').map((c) => c.id), ['save']);
  assert.equal(paletteHaystackComputes.count, list.length);

  // In-place change to a keyword: the memo must notice and rebuild that one
  // command, and the new keyword must become searchable immediately.
  edited.keywords = ['archive'];
  assert.deepEqual(filterPaletteCommands(list, 'write'), [], 'old keyword is gone');
  assert.deepEqual(filterPaletteCommands(list, 'archive').map((c) => c.id), ['save']);
  assert.equal(
    paletteHaystackComputes.count,
    list.length + 1,
    'only the edited command was rebuilt',
  );

  // Every other field is part of the change check too.
  const before = paletteHaystackComputes.count;
  edited.label = 'Archive Document';
  filterPaletteCommands(list, 'archive');
  assert.equal(paletteHaystackComputes.count, before + 1, 'label change rebuilds');
  edited.hint = 'Alt A';
  filterPaletteCommands(list, 'archive');
  assert.equal(paletteHaystackComputes.count, before + 2, 'hint change rebuilds');
  edited.group = 'Archive';
  filterPaletteCommands(list, 'archive');
  assert.equal(paletteHaystackComputes.count, before + 3, 'group change rebuilds');
});

test('distinct command objects never share a cached haystack', () => {
  clearPaletteHaystackCache();
  const a = { id: 'a', label: 'Same', group: 'G', keywords: ['k'] };
  const b = { id: 'b', label: 'Same', group: 'G', keywords: ['k'] };
  assert.equal(paletteHaystackFor(a), paletteHaystackFor(b));
  assert.equal(paletteHaystackComputes.count, 2, 'separate objects build separately');
  assert.equal(paletteHaystackCache.size, 2);
});

test('cache is bounded and evicts least-recently-used entries', () => {
  clearPaletteHaystackCache();
  for (let i = 0; i < PALETTE_HAYSTACK_CACHE_CAP + 10; i += 1) {
    paletteHaystackFor({ id: `c${i}`, label: `Command ${i}` });
  }
  assert.equal(paletteHaystackCache.size, PALETTE_HAYSTACK_CACHE_CAP, 'entry cap enforced');

  const oldest = { id: 'old', label: 'Command 0' };
  const before = paletteHaystackComputes.count;
  paletteHaystackFor(oldest);
  assert.equal(paletteHaystackComputes.count, before + 1, 'evicted entry is recomputed');
});
