// Perf regression for the launcher filter-bar owner search input.
// BEFORE: every `input` event on the owner field called onChange immediately,
// and the Stash launcher answers onChange with a full loadDomainHome() (two
// API GETs). Typing "ada" therefore fired three reloads.
// AFTER: rapid keystrokes collapse into one callback with the last value.
// Select/checkbox changes stay synchronous. Scalar counters only - no DOM
// deep-diff, no wall-clock timing assertions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
  OWNER_FILTER_DEBOUNCE_MS,
  createFilterInputDebouncer,
  renderFilterBar,
} = await import('../../src/js/suite/launcher/filter-bar.js');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('owner input debounce window is bounded', () => {
  assert.ok(OWNER_FILTER_DEBOUNCE_MS > 0 && OWNER_FILTER_DEBOUNCE_MS <= 1000);
});

test('createFilterInputDebouncer coalesces bursts and keeps the latest value', async () => {
  const seen = [];
  const d = createFilterInputDebouncer((v) => seen.push(v), 25);
  assert.equal(d.pending, false);
  d.schedule('a');
  d.schedule('ad');
  d.schedule('ada');
  assert.equal(d.pending, true);
  assert.equal(seen.length, 0, 'no callback before the window elapses');
  await wait(70);
  assert.equal(seen.length, 1, 'one callback for the whole burst');
  assert.equal(seen[0], 'ada', 'latest value wins');
  assert.equal(d.pending, false);
});

test('cancel drops a queued callback', async () => {
  let calls = 0;
  const d = createFilterInputDebouncer(() => { calls += 1; }, 20);
  d.schedule('x');
  assert.equal(d.pending, true);
  d.cancel();
  assert.equal(d.pending, false);
  await wait(60);
  assert.equal(calls, 0);
});

test('rendered owner search input debounces onChange to one reload', async () => {
  const window = new Window();
  globalThis.document = window.document;
  let calls = 0;
  let latest;
  const bar = renderFilterBar({ onChange: (f) => { calls += 1; latest = f; } });
  const ownerInput = bar.querySelector('input[type="search"]');
  assert.ok(ownerInput, 'owner search input exists');
  for (const value of ['a', 'ad', 'ada']) {
    ownerInput.value = value;
    ownerInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  assert.equal(calls, 0, 'no reload fired per keystroke');
  await wait(OWNER_FILTER_DEBOUNCE_MS + 60);
  assert.equal(calls, 1, 'the whole burst settles into one reload');
  assert.equal(latest.owner, 'ada', 'the final owner value is applied');
  assert.equal(typeof bar.cancelPendingFilterInput, 'function', 'teardown seam exposed');
});

test('select and checkbox changes remain synchronous', () => {
  const window = new Window();
  globalThis.document = window.document;
  const seen = [];
  const bar = renderFilterBar({
    collections: [{ id: 'c1', name: 'Work' }],
    onChange: (f) => { seen.push(f); },
  });
  const checkbox = bar.querySelector('input[type="checkbox"]');
  checkbox.checked = true;
  checkbox.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(seen.length, 1, 'checkbox still emits immediately');
  assert.equal(seen[0].pinned, true);
});
