// The UI command palette re-tokenizes the exact same query on every keystroke
// (`input` listener -> `render` -> `rankCommands` -> `filterCommands`). The
// token array is a pure function of the query string and immutable to callers,
// so it is memoized in a bounded LRU. These scalar tests pin one build across
// many calls, the fixed cap, and byte-for-byte filtering semantics.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  filterCommands,
  searchTokens,
  clearPaletteCoreTokenCache,
  paletteCoreTokenCache,
  paletteCoreTokenComputes,
  PALETTE_CORE_TOKEN_CACHE_CAP,
} = await import('../../src/js/ui/palette-core.js');

const COMMANDS = [
  { id: 'open-recent', label: 'Open Recent', group: 'File', keywords: ['last'], keys: ['Ctrl', 'O'] },
  { id: 'save-file', label: 'Save File', group: 'File', keywords: ['write'], keys: ['Ctrl', 'S'] },
  { id: 'close-tab', label: 'Close Tab', group: 'View', keywords: ['dismiss'], keys: ['Ctrl', 'W'] },
];

test('query tokens are split once, never per keystroke or repaint', () => {
  clearPaletteCoreTokenCache();
  const query = 'open  Recent';
  const first = searchTokens(query);
  assert.equal(paletteCoreTokenComputes.count, 1);
  assert.equal(Array.isArray(first), true);

  for (let i = 0; i < 2000; i += 1) {
    // Reference identity: the very same frozen array must be handed back.
    assert.equal(searchTokens('open  Recent'), first);
    filterCommands(COMMANDS, 'open  Recent');
  }
  assert.equal(paletteCoreTokenComputes.count, 1);
  assert.equal(paletteCoreTokenCache.size, 1);
});

test('token memo is capped and multi-token filtering semantics are unchanged', () => {
  clearPaletteCoreTokenCache();
  for (let i = 0; i < PALETTE_CORE_TOKEN_CACHE_CAP + 50; i += 1) {
    searchTokens(`query ${i}`);
  }
  assert.equal(paletteCoreTokenComputes.count, PALETTE_CORE_TOKEN_CACHE_CAP + 50);
  assert.ok(paletteCoreTokenCache.size <= PALETTE_CORE_TOKEN_CACHE_CAP);

  clearPaletteCoreTokenCache();
  assert.equal(paletteCoreTokenComputes.count, 0);
  assert.equal(paletteCoreTokenCache.size, 0);

  assert.deepEqual(searchTokens('  Open   RECENT  '), ['open', 'recent']);
  assert.deepEqual(searchTokens(''), []);
  assert.deepEqual(filterCommands(COMMANDS, 'open recent').map((c) => c.id), ['open-recent']);
  assert.deepEqual(filterCommands(COMMANDS, 'dismiss').map((c) => c.id), ['close-tab']);
  assert.deepEqual(filterCommands(COMMANDS, 'file').map((c) => c.id).sort(), ['close-tab', 'open-recent', 'save-file']);
  assert.equal(paletteCoreTokenComputes.count, 5);
});
