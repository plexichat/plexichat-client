// Perf + correctness regression for the unread-badge DOM refresh path.
//
// updateUnreadUI() used to run one `document.querySelector` with an
// interpolated `.channel-item[data-channel-id="..."]` selector for EVERY entry
// of AppState.unreadCounts, on every unread event (i.e. every incoming message).
// The sidebar rows are already rendered; a one-shot id -> element index built
// with a single querySelectorAll turns those repeated full-document scans into
// O(1) Map lookups. The index is rebuilt per call (never cached), so it is
// bounded by the rendered rows and cannot hold a stale / cross-account element.
//
// Perf is measured with deterministic document-query counts, not wall-clock:
// happy-dom's selector engine makes timing misleading. Counts are non-vacuous
// because the real helper and the real legacy expression are both exercised on
// the same DOM.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

import { buildChannelItemIndex } from '../../src/js/channel-item-index.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const FILLER = 300;  // non-channel nodes every legacy query must scan past
const ROWS = 120;    // rendered channel rows
const UNREAD = 100;  // channels with unread counts

function makeDoc(rows = ROWS, filler = FILLER) {
  const doc = window.document;
  doc.body.innerHTML = '';
  const frag = doc.createDocumentFragment();
  for (let i = 0; i < filler; i += 1) {
    const d = doc.createElement('div');
    d.className = 'message';
    d.textContent = 'm' + i;
    frag.appendChild(d);
  }
  for (let i = 0; i < rows; i += 1) {
    const el = doc.createElement('div');
    el.className = 'channel-item';
    el.setAttribute('data-channel-id', 'c' + i);
    el.innerHTML = '<span class="unread-count-badge">1</span>';
    frag.appendChild(el);
  }
  doc.body.appendChild(frag);
  return doc;
}

test('one document query builds the index; legacy needed one per unread row', () => {
  const doc = makeDoc();
  const counts = Array.from({ length: UNREAD }, (_, i) => 'c' + i);

  const realOne = doc.querySelector.bind(doc);
  const realAll = doc.querySelectorAll.bind(doc);
  let q1 = 0;
  let qAll = 0;
  doc.querySelector = (...args) => { q1 += 1; return realOne(...args); };
  doc.querySelectorAll = (...args) => { qAll += 1; return realAll(...args); };

  try {
    const index = buildChannelItemIndex(doc);
    let resolved = 0;
    for (const id of counts) {
      if (index.get(id) !== undefined) resolved += 1;
    }
    const indexedQueries = q1 + qAll;

    // The exact legacy lookup, reproduced on the same DOM for the "before"
    // measurement: one full-document CSS query per unread entry.
    for (const id of counts) {
      const item = doc.querySelector(`.channel-item[data-channel-id="${id}"]`);
      if (item) item.querySelector('.unread-count-badge');
    }
    const legacyQueries = q1 + qAll - indexedQueries;

    assert.equal(resolved, UNREAD, 'every unread id resolves through the map');
    assert.equal(index.size, ROWS, 'index has one entry per rendered row');
    assert.equal(indexedQueries, 1, 'new path: exactly one document query');
    assert.equal(legacyQueries, UNREAD, 'old path: one document query per unread row');
    assert.ok(indexedQueries < legacyQueries,
      `measured reduction: ${indexedQueries} query vs ${legacyQueries} queries`);
    assert.ok(legacyQueries / indexedQueries >= 100,
      'the reduction is large, not a constant-factor wash');
  } finally {
    doc.querySelector = realOne;
    doc.querySelectorAll = realAll;
  }
});

test('index keeps first-in-document-order match and reads ids verbatim', () => {
  const doc = makeDoc(3, 0);
  const first = doc.querySelector('.channel-item[data-channel-id="c1"]');

  const dup = doc.createElement('div');
  dup.className = 'channel-item';
  dup.setAttribute('data-channel-id', 'c1');
  dup.setAttribute('data-marker', 'duplicate');
  doc.body.appendChild(dup);

  const index = buildChannelItemIndex(doc);
  assert.ok(index.get('c1') === first, 'querySelector first-match semantics preserved');
  assert.ok(index.get('c1') !== dup, 'the later duplicate does not overwrite');
  assert.equal(index.has('missing'), false, 'absent ids are not present');

  // A hostile id is a plain Map key: no CSS escaping, no prototype pollution.
  const evil = doc.createElement('div');
  evil.className = 'channel-item';
  evil.setAttribute('data-channel-id', '__proto__');
  doc.body.appendChild(evil);
  const withEvil = buildChannelItemIndex(doc);
  assert.ok(withEvil.get('__proto__') === evil, 'arbitrary id stored as a plain key');
  assert.equal(Object.prototype.polluted, undefined, 'Object.prototype untouched');
});

test('index is per-call: a re-render never leaves stale elements behind', () => {
  const doc = makeDoc(2, 0);
  const before = buildChannelItemIndex(doc);
  const stale = before.get('c0');

  doc.body.innerHTML = '';
  const fresh = doc.createElement('div');
  fresh.className = 'channel-item';
  fresh.setAttribute('data-channel-id', 'c0');
  doc.body.appendChild(fresh);

  const after = buildChannelItemIndex(doc);
  assert.ok(after.get('c0') === fresh, 'fresh index points at the new row');
  assert.ok(after.get('c0') !== stale, 'no stale element from the previous render');
  assert.ok(before.get('c0') === stale, 'the old index is an isolated, immutable snapshot');
  assert.equal(after.size, 1, 'the new index reflects only the current DOM');
});

test('owner module uses the one-shot index, not a per-row interpolated selector', () => {
  const src = fs.readFileSync(
    new URL('../../src/js/modules/servers/parts/server-unread-create.js', import.meta.url),
    'utf8',
  );
  assert.ok(src.includes('buildChannelItemIndex'), 'uses the one-shot index helper');
  assert.ok(src.includes('channelItems.get(String(channelId))'), 'each unread row is a map lookup');
  assert.ok(!src.includes('.channel-item[data-channel-id="${'),
    'the per-row interpolated document.querySelector is gone');
});
