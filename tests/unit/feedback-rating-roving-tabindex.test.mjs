// UX-123 regression: the feedback star rating made all five stars Tab stops
// (tabindex 0) at render, and applyRating() toggled .active/aria-pressed on
// selection without re-deriving the tab stop -- leaving multiple/stale stops.
// Plain-stub scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  ratingTabStop,
  applyRatingRovingTabindex,
} from '../../src/js/settings/feedback/rating-roving-tabindex.js';

const stars = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, s) => n + (s.tabIndex === 0 ? 1 : 0), 0);

test('ratingTabStop derives the sole tab stop from the active rating', () => {
  assert.equal(ratingTabStop(5, 0), 0, 'unrated -> first star');
  assert.equal(ratingTabStop(5, 4), 3, 'rating 4 -> star index 3');
  assert.equal(ratingTabStop(5, 9), 4, 'out-of-range rating -> last star');
  assert.equal(ratingTabStop(5, -2), 0, 'invalid rating -> first star');
  assert.equal(ratingTabStop(0, 1), -1, 'empty group has no tab stop');
});

test('render gives exactly one tab stop from the active flag', () => {
  const list = stars(5);
  assert.equal(applyRatingRovingTabindex(list, 0), 0);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
  assert.equal(list[1].tabIndex, -1);
  assert.equal(list[4].tabIndex, -1);
});

test('a selection change re-derives the single tab stop', () => {
  const list = stars(5);
  applyRatingRovingTabindex(list, 0);
  assert.equal(tabStops(list), 1);
  applyRatingRovingTabindex(list, 4);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[3].tabIndex, 0);
  applyRatingRovingTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, 0);
  assert.equal(list[3].tabIndex, -1);
});

test('reset to unrated returns the sole tab stop to the first star', () => {
  const list = stars(5);
  applyRatingRovingTabindex(list, 5);
  assert.equal(list[4].tabIndex, 0);
  applyRatingRovingTabindex(list, 0);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
  assert.equal(list[4].tabIndex, -1);
});

test('feedback form wires the helper into both render and selection paths', () => {
  const src = readFileSync(new URL(
    '../../src/js/settings/feedback/index.js', import.meta.url), 'utf8');
  assert.equal(src.includes(
    "import { applyRatingRovingTabindex } from './rating-roving-tabindex.js';"), true);
  assert.equal(src.includes(
    'applyRatingRovingTabindex(stars, parseInt(ratingInput?.value, 10) || 0);'), true,
    'render path derives the tab stop from the markup rating');
  assert.equal(src.includes('applyRatingRovingTabindex(stars, rating);'), true,
    'selection path re-derives the tab stop');
  assert.equal(src.includes("star.setAttribute('tabindex', '0');"), false,
    'no longer one Tab stop per star');
});
