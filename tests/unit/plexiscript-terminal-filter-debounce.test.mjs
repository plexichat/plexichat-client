// Perf regression for the PlexiScript terminal query filter.
// BEFORE: every keystroke in the terminal filter query field called
// setTerminalFilter() -> rerenderTerminal(), which re-scanned and rebuilt the
// DOM for every buffered output line. A typed word paid for a full filter +
// repaint per character.
// AFTER: rapid input events collapse into one callback with the latest value;
// level <select> changes and line appends remain synchronous.
// Scalar counters and source assertions only - no DOM deep-diff, no
// wall-clock timing thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const {
  TERMINAL_FILTER_DEBOUNCE_MS,
  createTerminalFilterDebouncer,
} = await import('../../src/js/plexiscript/terminal-filter-debounce.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('terminal filter debounce window is bounded', () => {
  assert.ok(TERMINAL_FILTER_DEBOUNCE_MS > 0 && TERMINAL_FILTER_DEBOUNCE_MS <= 1000);
});

test('a burst of keystrokes produces exactly one filter application', async () => {
  const seen = [];
  const d = createTerminalFilterDebouncer((v) => seen.push(v), 25);
  assert.equal(d.pending, false);
  for (const value of 'TypeError'.split('')) d.schedule(value);
  assert.equal(d.pending, true);
  assert.equal(seen.length, 0, 'no rerender before the quiet window');
  await wait(70);
  assert.equal(seen.length, 1, 'one rerender for the whole burst');
  assert.equal(seen[0], 'r', 'the latest query wins');
  assert.equal(d.pending, false);
});

test('cancel drops a queued filter application', async () => {
  let calls = 0;
  const d = createTerminalFilterDebouncer(() => { calls += 1; }, 20);
  d.schedule('x');
  assert.equal(d.pending, true);
  d.cancel();
  assert.equal(d.pending, false);
  await wait(60);
  assert.equal(calls, 0);
});

test('the terminal query input is wired through the debouncer', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const source = fs.readFileSync(
    path.join(here, '../../src/js/plexiscript/toolbar.js'), 'utf8',
  );
  assert.ok(
    source.includes('import { createTerminalFilterDebouncer } from "./terminal-filter-debounce.js";'),
    'debouncer imported',
  );
  assert.ok(
    source.includes('createTerminalFilterDebouncer((query) => setTerminalFilter({ query }))'),
    'debounced callback applies the latest query',
  );
  assert.ok(
    source.includes('filterQuery.addEventListener("input", function () { filterDebouncer.schedule(this.value); });'),
    'input handler schedules instead of calling setTerminalFilter directly',
  );
  assert.ok(
    !source.includes('filterQuery.addEventListener("input", function () { setTerminalFilter({ query: this.value }); });'),
    'old per-keystroke path is gone',
  );
});
