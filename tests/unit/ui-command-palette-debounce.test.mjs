// Perf regression for the UI command palette query filter.
// BEFORE: every keystroke on the palette search box called
// setQuery() -> filter() + render(). filter() runs fuzzyMatch() over every
// registered command (building a fresh haystack string per command), sorts
// the scored list and caps it; render() then rebuilds the whole result DOM
// with per-option listeners. A typed word paid for a full scan + sort +
// repaint per character.
// AFTER: rapid input events collapse into one callback with the latest value;
// opening the palette (setQuery('')) and keyboard navigation stay synchronous.
// Scalar counters and exact source assertions only - no DOM deep-diff, no
// wall-clock timing thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const {
  COMMAND_PALETTE_FILTER_DEBOUNCE_MS,
  createCommandPaletteDebouncer,
} = await import('../../src/js/ui/command-palette-debounce.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('command palette filter debounce window is bounded', () => {
  assert.ok(COMMAND_PALETTE_FILTER_DEBOUNCE_MS > 0 && COMMAND_PALETTE_FILTER_DEBOUNCE_MS <= 1000);
});

test('a burst of keystrokes produces exactly one filter application', async () => {
  const seen = [];
  const d = createCommandPaletteDebouncer((v) => seen.push(v), 25);
  assert.equal(d.pending, false);
  for (const value of 'settings'.split('')) d.schedule(value);
  assert.equal(d.pending, true);
  assert.equal(seen.length, 0, 'no rescan before the quiet window');
  await wait(70);
  assert.equal(seen.length, 1, 'one rescan for the whole burst');
  assert.equal(seen[0], 's', 'the latest query wins');
  assert.equal(d.pending, false);
});

test('cancel drops a queued filter application', async () => {
  let calls = 0;
  const d = createCommandPaletteDebouncer(() => { calls += 1; }, 20);
  d.schedule('x');
  assert.equal(d.pending, true);
  d.cancel();
  assert.equal(d.pending, false);
  await wait(60);
  assert.equal(calls, 0);
});

test('the command palette input is wired through the debouncer', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(
    path.join(here, '../../src/js/ui/command-palette.js'), 'utf8',
  );
  assert.ok(
    source.includes("import { createCommandPaletteDebouncer } from './command-palette-debounce.js';"),
    'debouncer imported',
  );
  assert.ok(
    source.includes('createCommandPaletteDebouncer((value) => setQuery(value))'),
    'debounced callback applies the latest query',
  );
  assert.ok(
    source.includes("search.addEventListener('input', () => filterDebouncer.schedule(search.value));"),
    'input handler schedules instead of calling setQuery directly',
  );
  assert.ok(
    !source.includes("search.addEventListener('input', () => setQuery(search.value));"),
    'old per-keystroke path is gone',
  );
  assert.ok(source.includes('filterDebouncer.cancel();'), 'close drops a queued application');
});
