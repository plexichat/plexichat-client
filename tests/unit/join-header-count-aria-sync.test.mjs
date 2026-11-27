// A11Y regression (WCAG 4.1.2 / 4.1.3): the retained active-Joins header
// chip painted its count once and set aria-label only at creation; later
// roster changes hit an early return, leaving both stale. One helper now
// derives the count/name/title and rewrites them on every update path.
// Scalar attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

import {
  normalizeJoinCount,
  joinHeaderLabel,
  joinHeaderTitle,
  syncJoinHeaderCount,
} from '../../src/js/join-header-count-aria.js?join-count-a11y';

const SOURCE = readFileSync(
  new URL('../../src/js/join.js', import.meta.url), 'utf8',
);

test('join count normalizes scalar input and derives one shared label', () => {
  assert.equal(normalizeJoinCount(3), 3);
  assert.equal(normalizeJoinCount('5'), 5);
  assert.equal(normalizeJoinCount(-2), 0);
  assert.equal(normalizeJoinCount('nope'), 0);
  assert.equal(normalizeJoinCount(undefined), 0);
  assert.equal(joinHeaderLabel(2), 'Open Join connections (2 active)');
  assert.equal(joinHeaderLabel(undefined), 'Open Join connections (0 active)');
  assert.equal(joinHeaderTitle(3), '3 active Joins');
});

test('retained chip is created with polite live-region semantics', () => {
  const start = SOURCE.indexOf('addJoinHeaderIcon() {');
  const end = SOURCE.indexOf('showJoinPanel() {', start);
  assert.ok(start >= 0 && end > start, 'header chip builder block is present');
  const block = SOURCE.slice(start, end);
  assert.match(block, /class="Join-count" role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(block, /syncJoinHeaderCount\(existing, this\.activeJoins\.size\)/);
  assert.match(block, /syncJoinHeaderCount\(icon, this\.activeJoins\.size\)/);
  assert.match(block, /setAttribute\(\s*['"]aria-label['"]/);
});

test('every roster update path resyncs the retained chip', () => {
  assert.match(
    SOURCE,
    /import \{[\s\S]*?syncJoinHeaderCount[\s\S]*?\} from '\.\/join-header-count-aria\.js'/,
  );
  const start = SOURCE.indexOf('addJoinIndicators() {');
  const end = SOURCE.indexOf('addJoinServerBadges() {', start);
  assert.ok(start >= 0 && end > start, 'indicator update block is present');
  const block = SOURCE.slice(start, end);
  assert.match(block, /syncJoinHeaderCount\(chip, this\.activeJoins\.size\)/);
});

test('sync rewrites badge, glyph title and chip name on a retained node', () => {
  const win = new Window();
  const chip = win.document.createElement('div');
  chip.className = 'Join-header-icon';
  chip.innerHTML = '<i class="ph ph-sign-in"></i>'
    + '<span class="Join-count" role="status" aria-live="polite" aria-atomic="true"></span>';
  chip.setAttribute('role', 'button');
  chip.setAttribute('tabindex', '0');

  assert.equal(syncJoinHeaderCount(null, 1), false);
  assert.equal(syncJoinHeaderCount(chip, 1), true);
  const badge = chip.querySelector('.Join-count');
  assert.equal(badge.textContent, '1');
  assert.equal(badge.getAttribute('aria-label'), 'Open Join connections (1 active)');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(chip.querySelector('i').getAttribute('title'), '1 active Joins');
  assert.equal(chip.getAttribute('aria-label'), 'Open Join connections (1 active)');

  // Same retained node, later count: every field follows, none goes stale.
  syncJoinHeaderCount(chip, 3);
  assert.equal(badge.textContent, '3');
  assert.equal(badge.getAttribute('aria-label'), 'Open Join connections (3 active)');
  assert.equal(chip.querySelector('i').getAttribute('title'), '3 active Joins');
  assert.equal(chip.getAttribute('aria-label'), 'Open Join connections (3 active)');

  syncJoinHeaderCount(chip, 0);
  assert.equal(badge.textContent, '0');
  assert.equal(chip.getAttribute('aria-label'), 'Open Join connections (0 active)');
});
