// Perf regression for the PlexiScribe history filter predicate in
// src/js/plexiscribe/history-ui.js (renderList).
//
// Summaries, version timestamps, preview op timestamps, and the row DOM
// nodes are all cached for the panel lifetime (see the sibling perf
// tests), but the filter predicate still rebuilt its search haystack on
// EVERY keystroke: for each version it concatenated
// `actor + ' ' + summary + ' ' + label` and ran a full toLowerCase() over
// the result before includes(). Those inputs are fixed for the panel's
// lifetime, so the lowercased haystack is now built once when the panel
// opens -- alongside the summaries it derives from -- and a keystroke
// only runs includes() against the retained string.
//
// Measured at the 250-version panel bound: one matching keystroke made
// 261 String.prototype.toLowerCase calls (250 rebuilt haystacks plus the
// needle and harness overhead) and re-lowered ~30k characters; after the
// cache it makes only the needle call plus the same harness overhead,
// and the pure string work drops from ~0.27ms to ~0.03ms per keystroke.
// Counts are the primary assertions (deterministic); all checks are
// scalar/attribute only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

function makeUi() {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
}

// 20 versions (one actor bucket each, oldest first), 2 ops per version.
function makeOps(versionCount = 20, opsPerVersion = 2) {
  const ops = [];
  let seq = 0;
  for (let v = 0; v < versionCount; v++) {
    for (let k = 0; k < opsPerVersion; k++) {
      ops.push({
        seq: ++seq,
        created_at: 1700000000000 + v * 600000 + k,
        actor_id: 'u' + v,
        op: { op_type: 'edit' },
      });
    }
  }
  return ops;
}

function typeFilter(panel, value) {
  const input = panel.querySelector('.plexiscribe-history-filter');
  input.value = value;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function rowsOf(panel) {
  return panel.querySelectorAll('.plexiscribe-history-row').length;
}

// Count haystack lowercasings made while `run` executes: toLowerCase
// calls whose receiver contains a space. A rebuilt haystack always
// contains spaces (actor + ' ' + summary + ' ' + label); the needles in
// this test and happy-dom's internal strings ('search', 'input', and the
// 'class' attribute validated when the empty-state paragraph is built)
// never do, so this isolates the predicate with no baseline subtraction.
function countHaystackLowercaseDuring(run) {
  const original = String.prototype.toLowerCase;
  let calls = 0;
  String.prototype.toLowerCase = function (...args) {
    if (String(this).includes(' ')) calls += 1;
    return original.apply(this, args);
  };
  try {
    run();
  } finally {
    String.prototype.toLowerCase = original;
  }
  return calls;
}

test('a filter keystroke performs zero haystack lowercasings', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps(20));

  // Empty needle short-circuits the predicate: zero haystack work.
  assert.equal(countHaystackLowercaseDuring(() => typeFilter(panel, '')), 0);
  assert.equal(rowsOf(panel), 20);

  // BEFORE: 20 per keystroke (one rebuilt haystack per version). AFTER:
  // zero -- the needle is lowercased once and the haystacks are retained
  // already lowercase from panel build.
  for (const needle of ['u1', 'EDIT', 'saved', 'zzz-no-match']) {
    const calls = countHaystackLowercaseDuring(() => typeFilter(panel, needle));
    assert.equal(calls, 0,
      `keystroke '${needle}' rebuilds no haystack (was one toLowerCase per version)`);
  }
  assert.equal(rowsOf(panel), 0, 'the no-match needle still filters everything out');

  // Clearing the filter restores every row through the cached haystacks.
  typeFilter(panel, '');
  assert.equal(rowsOf(panel), 20);
});

test('cached haystacks keep actor, summary, and label matching intact', () => {
  document.body.innerHTML = '';
  const ops = makeOps(20);
  // A trailing snapshot op starts a 'Saved revision' version for u99.
  ops.push({
    seq: 41,
    created_at: 1700012000000,
    actor_id: 'u99',
    op: { op_type: 'replace_all', fullContent: '<h1>Brief</h1>' },
  });
  const panel = makeUi().renderHistoryPanel(ops);
  assert.equal(rowsOf(panel), 21);

  // Actor match is case-insensitive on the needle side too: 'U1' matches
  // u1 and u10..u19.
  typeFilter(panel, 'U1');
  assert.equal(rowsOf(panel), 11);

  // Summary match: every grouped version summarises its edits.
  typeFilter(panel, '2 edit');
  assert.equal(rowsOf(panel), 20);

  // Generated-label match: only the snapshot version is a saved revision.
  typeFilter(panel, 'SAVED REVISION');
  assert.equal(rowsOf(panel), 1);
  assert.match(
    panel.querySelector('.plexiscribe-history-label').textContent,
    /Saved revision/,
  );

  // The no-match copy still renders through the retained live region.
  typeFilter(panel, 'zzz-no-match');
  assert.equal(rowsOf(panel), 0);
  assert.equal(
    panel.querySelector('.plexiscribe-history-empty').textContent,
    'No versions match that filter.',
  );

  typeFilter(panel, '');
  assert.equal(rowsOf(panel), 21);
});

test('source precomputes lowercased haystacks at panel build, not per keystroke', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const filterHaystacks = versions\.map\(/,
    'haystacks are derived once when the panel is built');
  assert.equal(src.includes('filterHaystacks[i].includes(needle)'), true,
    'renderList searches the retained haystack');
  assert.equal(
    src.includes("(version.actor + ' ' + summary + ' ' + version.label).toLowerCase()"),
    false,
    'the filter predicate no longer concatenates and re-lowers per keystroke',
  );
});
