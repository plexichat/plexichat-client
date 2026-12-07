// Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
// Messages): the PlexiBoard home section-count span ("N" beside "Recent
// boards" / "Pinned boards" / "Shared with me") was painted as a bare numeral
// with no role, no accessible name and no live-region semantics, so assistive
// tech heard an orphan number. The sync helper now paints the text, its name
// and the live semantics from the same normalized count. Scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  normalizeSectionCount,
  sectionCountLabel,
  syncSectionCount,
} from '../../src/js/suite/apps/plexiboard/section-count-aria.js';

const BOARDS_SRC = readFileSync(
  new URL('../../src/js/suite/apps/plexiboard/boards.js', import.meta.url),
  'utf8',
);

function stubNode() {
  const attrs = Object.create(null);
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('section counts normalize untrusted values', () => {
  assert.equal(normalizeSectionCount(3), 3);
  assert.equal(normalizeSectionCount('7'), 7);
  assert.equal(normalizeSectionCount(-4), 0);
  assert.equal(normalizeSectionCount('nope'), 0);
  assert.equal(normalizeSectionCount(2.9), 2);
  assert.equal(normalizeSectionCount(Infinity), 0);
});

test('accessible name mirrors the painted section count', () => {
  assert.equal(sectionCountLabel('Recent boards', 3), '3 Recent boards');
  assert.equal(sectionCountLabel('Pinned boards', 1), '1 Pinned boards');
  assert.equal(sectionCountLabel('Shared with me', '5'), '5 Shared with me');
  assert.equal(sectionCountLabel('Recent boards', undefined), '0 Recent boards');
  assert.equal(sectionCountLabel('', 2), '2 Boards');
});

test('sync paints text, name and live semantics together', () => {
  const node = stubNode();
  assert.equal(syncSectionCount(node, 'Recent boards', 2), true);
  assert.equal(node.textContent, '2');
  assert.equal(node.getAttribute('role'), 'status');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(node.getAttribute('aria-label'), '2 Recent boards');
  // A later count change rewrites the very same node's name with its text.
  syncSectionCount(node, 'Recent boards', 4);
  assert.equal(node.textContent, '4');
  assert.equal(node.getAttribute('aria-label'), '4 Recent boards');
  assert.equal(syncSectionCount(null, 'Pinned boards', 1), false);
});

test('every section count write routes through the sync helper', () => {
  assert.match(BOARDS_SRC, /import \{ syncSectionCount \} from '\.\/section-count-aria\.js';/);
  assert.match(BOARDS_SRC, /syncSectionCount\(count, label \|\| 'Boards', boards\.length\);/);
  assert.doesNotMatch(
    BOARDS_SRC,
    /el\('span', 'plexiboard-section-count', String\(boards\.length\)\)/,
    'no path paints a bare numeral without syncing the name',
  );
});
