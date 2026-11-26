// Perf regression for the PlexiScript Quick Open palette (Ctrl+P) filter.
// BEFORE: every keystroke called render() -> rankQuickOpen() scanned every
// project file (fuzzy score + recency + full sort) and rebuilt up to 50 DOM
// rows. AFTER: rapid input events collapse into one callback with the latest
// value; opening the palette and arrow-key navigation stay synchronous.
// Scalar counters and source assertions only - no DOM deep-diff, no
// wall-clock timing thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const {
  QUICK_OPEN_FILTER_DEBOUNCE_MS,
  createQuickOpenDebouncer,
} = await import('../../src/js/plexiscript/quick-open-debounce.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('quick open filter debounce window is bounded', () => {
  assert.ok(QUICK_OPEN_FILTER_DEBOUNCE_MS > 0 && QUICK_OPEN_FILTER_DEBOUNCE_MS <= 1000);
});

test('a burst of keystrokes produces exactly one filter application', async () => {
  const seen = [];
  const d = createQuickOpenDebouncer((v) => seen.push(v), 25);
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
  const d = createQuickOpenDebouncer(() => { calls += 1; }, 20);
  d.schedule('x');
  assert.equal(d.pending, true);
  d.cancel();
  assert.equal(d.pending, false);
  await wait(60);
  assert.equal(calls, 0);
});

test('the quick open input is wired through the debouncer', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(
    path.join(here, '../../src/js/plexiscript/quick-open-palette.js'), 'utf8',
  );
  assert.ok(
    source.includes("import { createQuickOpenDebouncer } from './quick-open-debounce.js';"),
    'debouncer imported',
  );
  assert.ok(
    source.includes("createQuickOpenDebouncer(function (value) { render(value); })"),
    'debounced callback applies the latest query',
  );
  assert.ok(
    source.includes("input.addEventListener('input', function () { filterDebouncer.schedule(input.value); });"),
    'input handler schedules instead of calling render directly',
  );
  assert.ok(
    !source.includes("input.addEventListener('input', function () { render(input.value); });"),
    'old per-keystroke path is gone',
  );
  assert.ok(source.includes('filterDebouncer.cancel();'), 'close drops a queued application');
});
