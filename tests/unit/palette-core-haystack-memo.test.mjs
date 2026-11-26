// The UI command palette filters the whole command registry on every
// keystroke. Its search haystacks depend only on command text, never on the
// query, so they are memoized in a bounded, change-detecting LRU (mirroring
// suite/shared/command-palette.js). These tests pin byte-for-byte parity with
// the old inline derivation, fewer derivations across keystrokes, no stale
// data when a command is edited, isolation between distinct command objects,
// and the fixed entry cap. All assertions are boolean checks.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  filterCommands,
  searchableText,
  paletteCoreHaystackCache,
  paletteCoreHaystackComputes,
  PALETTE_CORE_HAYSTACK_CACHE_CAP,
  clearPaletteCoreHaystackCache,
} = await import('../../src/js/ui/palette-core.js');

function commands() {
  return [
    { id: 'view.channels', label: 'View channels', group: 'Navigate', keywords: ['sidebar'] },
    { id: 'view.members', label: 'View members', group: 'Navigate', hint: ['Ctrl', 'M'] },
    {
      id: 'theme',
      label: 'Change theme',
      group: 'Appearance',
      children: [
        { id: 'theme.dark', label: 'Dark theme', group: 'Appearance' },
        { id: 'theme.light', label: 'Light theme', group: 'Appearance' },
      ],
    },
    { id: 'search', label: 'Search messages', group: 'Find', keys: 'Ctrl /', keywords: ['find'] },
  ];
}

// The exact derivation used before the memo was introduced.
function oldSearchableText(command) {
  const hint = command.hint || command.keys;
  const hintText = Array.isArray(hint) ? hint.join(' ') : (hint || '');
  return [
    command.label,
    command.id,
    command.group,
    ...(command.keywords || []),
    hintText,
  ].filter(Boolean).join(' ').toLowerCase();
}
function oldFilter(list, query) {
  const tokens = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return list.slice();
  return list.filter((command) => {
    const haystack = oldSearchableText(command);
    return tokens.every((token) => haystack.includes(token));
  });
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

test('memoized searchableText is byte-for-byte identical to the old derivation', () => {
  clearPaletteCoreHaystackCache();
  for (const command of commands()) {
    assert.ok(searchableText(command) === oldSearchableText(command));
  }
});

test('filterCommands results match the original implementation for every query', () => {
  clearPaletteCoreHaystackCache();
  const list = commands();
  for (const query of ['', 'MEMBERS', 'sidebar', 'find search', 'ctrl', 'theme', 'nope']) {
    assert.deepEqual(filterCommands(list, query).map((c) => c.id),
      oldFilter(list, query).map((c) => c.id), `query ${query}`);
  }
});

test('before/after: repeated keystrokes stop lowercasing command haystacks', () => {
  clearPaletteCoreHaystackCache();
  const list = commands();
  // The receiver of toLowerCase in searchableText is the pre-lowercase join.
  const receivers = list.map((c) => {
    const hint = c.hint || c.keys;
    const hintText = Array.isArray(hint) ? hint.join(' ') : (hint || '');
    return [c.label, c.id, c.group, ...(c.keywords || []), hintText].filter(Boolean).join(' ');
  });
  const queries = ['view', 'vie', 'vi', 'v', 'theme', 'ctrl', 'find', 'search', 'nope', ''];

  // BEFORE: the old inline derivation rebuilds and lowercases every haystack
  // on every keystroke.
  const before = countHaystackLowercases(receivers, () => {
    for (const query of queries) oldFilter(list, query);
  });

  // AFTER: the memo builds each haystack once; later queries reuse it.
  list.forEach(searchableText);
  const primed = paletteCoreHaystackComputes.count;
  const after = countHaystackLowercases(receivers, () => {
    for (const query of queries) filterCommands(list, query);
  });

  const nonEmptyQueries = queries.filter(Boolean).length;
  assert.ok(before > 0, 'the old path did real haystack work');
  assert.ok(before === nonEmptyQueries * list.length, 'one haystack lowercase per command per keystroke');
  assert.ok(after === 0, 'no command haystack is lowercased again on memo hits');
  assert.ok(paletteCoreHaystackComputes.count === primed, 'no new derivations after priming');
});

test('haystacks are built once per command, not once per keystroke', () => {
  clearPaletteCoreHaystackCache();
  const list = commands();
  for (let i = 0; i < 25; i += 1) filterCommands(list, `q${i}`);
  assert.ok(paletteCoreHaystackComputes.count === list.length, 'one build per distinct command');
  assert.ok(paletteCoreHaystackCache.size === list.length);
});

test('editing a command invalidates only its entry (no stale data)', () => {
  clearPaletteCoreHaystackCache();
  const list = commands();
  const edited = list[0];
  assert.deepEqual(filterCommands(list, 'sidebar').map((c) => c.id), ['view.channels']);
  assert.ok(paletteCoreHaystackComputes.count === list.length);

  edited.keywords = ['archive'];
  assert.ok(filterCommands(list, 'sidebar').length === 0, 'old keyword is gone');
  assert.deepEqual(filterCommands(list, 'archive').map((c) => c.id), ['view.channels']);
  assert.ok(paletteCoreHaystackComputes.count === list.length + 1, 'only the edited command rebuilt');

  const before = paletteCoreHaystackComputes.count;
  edited.label = 'Archive channels';
  filterCommands(list, 'archive');
  assert.ok(paletteCoreHaystackComputes.count === before + 1, 'label change rebuilds');
  edited.hint = 'Alt A';
  filterCommands(list, 'archive');
  assert.ok(paletteCoreHaystackComputes.count === before + 2, 'hint change rebuilds');
  edited.group = 'Archive';
  filterCommands(list, 'archive');
  assert.ok(paletteCoreHaystackComputes.count === before + 3, 'group change rebuilds');
});

test('distinct command objects never share a cached haystack', () => {
  clearPaletteCoreHaystackCache();
  const a = { id: 'x', label: 'Same', group: 'G', keywords: ['k'] };
  const b = { id: 'x', label: 'Same', group: 'G', keywords: ['k'] };
  assert.ok(a !== b, 'distinct objects');
  assert.ok(searchableText(a) === searchableText(b));
  assert.ok(paletteCoreHaystackComputes.count === 2, 'separate objects build separately');
  assert.ok(paletteCoreHaystackCache.size === 2);
});

test('cache is bounded and evicts least-recently-used entries', () => {
  clearPaletteCoreHaystackCache();
  const all = [];
  for (let i = 0; i < PALETTE_CORE_HAYSTACK_CACHE_CAP + 10; i += 1) {
    const command = { id: `c${i}`, label: `Command ${i}` };
    all.push(command);
    searchableText(command);
  }
  assert.ok(paletteCoreHaystackCache.size === PALETTE_CORE_HAYSTACK_CACHE_CAP,
    'cache never exceeds its cap');
  assert.ok(paletteCoreHaystackCache.has(all[0]) === false, 'oldest entry was evicted');
  assert.ok(paletteCoreHaystackCache.has(all[all.length - 1]) === true, 'newest entry is retained');
});
