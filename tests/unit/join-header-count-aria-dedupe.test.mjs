// A11Y regression (WCAG 4.1.3): the active-Joins header badge is a retained
// polite live region (role=status, aria-live=polite, aria-atomic=true) and
// addJoinIndicators() resyncs it on every roster change. Repainting identical
// text still replaces the region's text node, so an unchanged count was
// re-announced on every presence/member update. The sibling Joined-members
// count already gates its paint on a real change; the header count must do the
// same. Scalar assertions only -- a recording stub, no happy-dom deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

import { syncJoinHeaderCount } from '../../src/js/join-header-count-aria.js?join-count-dedupe';

/** Minimal retained-node stub that records every live-region text write. */
function makeNode(initialText = '') {
  let text = initialText;
  const writes = [];
  const attrs = Object.create(null);
  return {
    writes,
    attrs,
    get textContent() { return text; },
    set textContent(value) { text = value; writes.push(value); },
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

/** Retained chip stub exposing the badge and glyph the helper queries. */
function makeChip() {
  const badge = makeNode();
  const glyph = makeNode();
  const attrs = Object.create(null);
  return {
    badge,
    glyph,
    attrs,
    querySelector(selector) {
      if (selector === '.Join-count') return badge;
      if (selector === 'i') return glyph;
      return null;
    },
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('an unchanged active-Join count is not rewritten into the polite badge', () => {
  const chip = makeChip();

  assert.equal(syncJoinHeaderCount(chip, 2), true);
  assert.deepEqual(chip.badge.writes, ['2'], 'first paint writes the count');

  assert.equal(syncJoinHeaderCount(chip, 2), true);
  assert.equal(chip.badge.writes.length, 1,
    'a roster refresh with the same count must not re-announce it');

  // The accessible name still tracks the count on the repeat.
  assert.equal(chip.badge.getAttribute('aria-label'), 'Open Join connections (2 active)');
  assert.equal(chip.getAttribute('aria-label'), 'Open Join connections (2 active)');
  assert.equal(chip.glyph.getAttribute('title'), '2 active Joins');
});

test('a real active-Join count change still paints and renames', () => {
  const chip = makeChip();

  syncJoinHeaderCount(chip, 1);
  syncJoinHeaderCount(chip, 1);
  syncJoinHeaderCount(chip, 3);

  assert.deepEqual(chip.badge.writes, ['1', '3'],
    'only the distinct counts reach the live region');
  assert.equal(chip.badge.getAttribute('aria-label'), 'Open Join connections (3 active)');
  assert.equal(chip.getAttribute('aria-label'), 'Open Join connections (3 active)');
});
