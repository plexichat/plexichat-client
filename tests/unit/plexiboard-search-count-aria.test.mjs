// Accessibility regression (WCAG 4.1.2 Name, Role, Value / 4.1.3 Status
// Messages): the PlexiBoard board-search result count ("N boards") was painted
// with a bare textContent assignment and only aria-live="polite": no role, no
// accessible name and no atomic live semantics. The sync helper now derives the
// painted text, its name and the live semantics from one normalized count.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  normalizeBoardResultCount,
  boardResultCountLabel,
  syncBoardSearchStatus,
} from '../../src/js/suite/apps/plexiboard/search-count-aria.js';

const SEARCH_SRC = readFileSync(
  new URL('../../src/js/suite/apps/plexiboard/search.js', import.meta.url),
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

test('board result counts normalize untrusted values', () => {
  assert.equal(normalizeBoardResultCount(3), 3);
  assert.equal(normalizeBoardResultCount('7'), 7);
  assert.equal(normalizeBoardResultCount(-4), 0);
  assert.equal(normalizeBoardResultCount('nope'), 0);
  assert.equal(normalizeBoardResultCount(2.9), 2);
  assert.equal(normalizeBoardResultCount(Infinity), 0);
});

test('accessible name mirrors the painted result count', () => {
  assert.equal(boardResultCountLabel(3), '3 boards');
  assert.equal(boardResultCountLabel(1), '1 board');
  assert.equal(boardResultCountLabel('5'), '5 boards');
  assert.equal(boardResultCountLabel(undefined), '0 boards');
  assert.equal(boardResultCountLabel(0), '0 boards');
});

test('sync paints text, name and live semantics together', () => {
  const node = stubNode();
  assert.equal(syncBoardSearchStatus(node, 2), true);
  assert.equal(node.textContent, '2 boards');
  assert.equal(node.getAttribute('role'), 'status');
  assert.equal(node.getAttribute('aria-live'), 'polite');
  assert.equal(node.getAttribute('aria-atomic'), 'true');
  assert.equal(node.getAttribute('aria-label'), '2 boards');
  // A later count change rewrites the very same node's name with its text.
  syncBoardSearchStatus(node, 4);
  assert.equal(node.textContent, '4 boards');
  assert.equal(node.getAttribute('aria-label'), '4 boards');
  assert.equal(syncBoardSearchStatus(null, 1), false);
});

test('every board-search result-count write routes through the sync helper', () => {
  assert.match(SEARCH_SRC, /import \{ syncBoardSearchStatus \} from '\.\/search-count-aria\.js';/);
  assert.match(SEARCH_SRC, /syncBoardSearchStatus\(status, count\);/);
  assert.doesNotMatch(SEARCH_SRC, /status\.textContent = `\$\{count\} board/);
  assert.doesNotMatch(SEARCH_SRC, /status\.setAttribute\('aria-live', 'polite'\);/);
});
