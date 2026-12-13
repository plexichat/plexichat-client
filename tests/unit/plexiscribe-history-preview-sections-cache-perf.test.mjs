// Perf regression for the PlexiScribe history preview sections in
// src/js/plexiscribe/history-ui.js (showPreview).
//
// Summaries, version timestamps, per-op timestamps, filter haystacks, and
// list rows are all cached for the panel lifetime (see the sibling perf
// tests), but showPreview() still rebuilt every preview section on EVERY
// open -- including re-opening a version already previewed in this panel
// (preview A, preview B, preview A again): one createElement per op plus
// one text concatenation per op, and for a snapshot version,
// snapshotSnippet()'s two regex passes over the ENTIRE snapshot document
// to produce at most 241 chars (measured ~7.3ms per open on a 175k-char
// snapshot, 50 opens = 365ms). Those sections are pure functions of the
// fixed version/summary/timestamp for the panel's lifetime, so they are
// now built on a version's first preview and retained (WeakMap keyed by
// the version object, like formattedOpTimes): later opens re-append the
// identical nodes into the mount fragment with zero createElement calls,
// zero snapshotSnippet passes, and zero op_type reads.
//
// Operation counts and node identity are the primary assertions
// (deterministic); all checks are scalar/attribute only -- no DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createHistoryUi } = await import('../../src/js/plexiscribe/history-ui.js');

let createElementCalls = 0;
const realCreateElement = window.document.createElement.bind(window.document);
window.document.createElement = (tag) => {
  createElementCalls += 1;
  return realCreateElement(tag);
};

let aliceOpTypeReads = 0;

function makeUi() {
  return createHistoryUi({
    state: { artifactId: 'a1', historyLabels: Object.create(null) },
    restoreDocument() {},
  });
}

// Alice: 10 edits in one bucket. Bob: one big snapshot op. Carol: 2 edits.
// Rows are newest-first: Carol (0), Bob snapshot (1), Alice (2).
function makeOps() {
  const ops = [];
  let seq = 0;
  for (let k = 0; k < 10; k++) {
    ops.push({
      seq: ++seq,
      created_at: 1700000000000 + k * 1000,
      actor_id: 'alice',
      op: {
        get op_type() {
          aliceOpTypeReads += 1;
          return 'edit';
        },
      },
    });
  }
  ops.push({
    seq: ++seq,
    created_at: 1700001000000,
    actor_id: 'bob',
    op: {
      op_type: 'replace_all',
      fullContent: '<h1>Snapshot title</h1><p>' + 'body text '.repeat(2000) + '</p>',
    },
  });
  for (let k = 0; k < 2; k++) {
    ops.push({
      seq: ++seq,
      created_at: 1700002000000 + k * 1000,
      actor_id: 'carol',
      op: { op_type: 'edit' },
    });
  }
  return ops;
}

function previewButton(panel, rowIndex) {
  return panel.querySelectorAll('.plexiscribe-history-row')[rowIndex]
    .querySelectorAll('.plexiscribe-history-actions button')[0];
}

function previewOf(panel) {
  return panel.querySelector('.plexiscribe-history-preview');
}

test('re-opening a previewed version builds zero sections and reads zero op types', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());
  assert.equal(panel.querySelectorAll('.plexiscribe-history-row').length, 3);

  aliceOpTypeReads = 0;
  createElementCalls = 0;
  previewButton(panel, 2).click();
  // First open builds heading + summary + ops list + one <li> per op.
  assert.equal(createElementCalls, 13, 'first preview builds its 13 section elements');
  assert.equal(aliceOpTypeReads, 10, 'first preview reads each op_type once for the ops list');
  const firstHeading = previewOf(panel).querySelector('.plexiscribe-history-preview-title').textContent;
  const firstOpsText = [...previewOf(panel).querySelectorAll('.plexiscribe-history-preview-ops li')]
    .map((li) => li.textContent).join('|');
  const firstOpsList = previewOf(panel).querySelector('.plexiscribe-history-preview-ops');
  assert.match(firstHeading, /Edits · .* · by alice/);
  assert.match(firstOpsText, /edit · user alice · /);

  // Preview a different version in between (the A -> B -> A case).
  previewButton(panel, 0).click();
  assert.match(
    previewOf(panel).querySelector('.plexiscribe-history-preview-title').textContent,
    /by carol/,
  );

  aliceOpTypeReads = 0;
  createElementCalls = 0;
  previewButton(panel, 2).click();
  assert.equal(createElementCalls, 0,
    're-open builds no section elements (was 13: heading, summary, ul, 10 li)');
  assert.equal(aliceOpTypeReads, 0,
    're-open reads no op_type (ops list text is retained, not rebuilt)');
  assert.ok(previewOf(panel).querySelector('.plexiscribe-history-preview-ops') === firstOpsList,
    'the retained ops list node itself is re-mounted');
  assert.equal(previewOf(panel).querySelector('.plexiscribe-history-preview-title').textContent, firstHeading);
  assert.equal(
    [...previewOf(panel).querySelectorAll('.plexiscribe-history-preview-ops li')]
      .map((li) => li.textContent).join('|'),
    firstOpsText,
    'op rows render identical text from the retained sections',
  );

  // A second re-open is still free.
  createElementCalls = 0;
  previewButton(panel, 2).click();
  assert.equal(createElementCalls, 0, 'every later re-open stays at zero builds');
});

test('re-opening a snapshot preview reuses the snippet instead of re-deriving it', () => {
  document.body.innerHTML = '';
  const panel = makeUi().renderHistoryPanel(makeOps());

  createElementCalls = 0;
  previewButton(panel, 1).click();
  const firstSnippet = previewOf(panel).querySelector('.plexiscribe-history-preview-snippet');
  assert.match(firstSnippet.textContent, /^Snapshot title body text/);
  assert.equal(firstSnippet.textContent.length, 241, 'snippet is the bounded 240-char-plus-ellipsis text');

  previewButton(panel, 0).click();

  createElementCalls = 0;
  previewButton(panel, 1).click();
  assert.equal(createElementCalls, 0,
    'snapshot re-open builds nothing (was 5 elements plus a full-document snapshotSnippet pass)');
  assert.ok(previewOf(panel).querySelector('.plexiscribe-history-preview-snippet') === firstSnippet,
    'the retained snippet node is re-mounted verbatim');
  assert.equal(previewOf(panel).querySelectorAll('.plexiscribe-history-preview-ops li').length, 1);
});

test('source caches built preview sections per version instead of rebuilding per open', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/plexiscribe/history-ui.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /const previewSections = new WeakMap\(\)/,
    'preview sections are cached per version object for the panel lifetime');
  assert.equal(src.includes('previewSections.get(version)'), true,
    'showPreview reads the per-version section cache');
  assert.equal(src.includes('previewSections.set(version, sections)'), true,
    'showPreview populates the cache on first preview');
  assert.equal(src.includes('for (const section of sections) fragment.appendChild(section)'), true,
    'cached opens mount the retained sections into the fragment');
});
