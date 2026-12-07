// A11Y regression (WCAG 4.1.2 / 4.1.3): the retained "Joined Members — N"
// section count was painted once at creation and the builder returned early on
// every later roster change, leaving a visual-only numeral with no accessible
// name and no live region. One helper now derives the count/name and rewrites
// them on every update path. Scalar/attribute assertions only -- no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeJoinMemberCount,
  joinedMembersLabel,
  syncJoinedMembersCount,
} from '../../src/js/join-member-count-aria.js';

const SOURCE = readFileSync(new URL('../../src/js/join.js', import.meta.url), 'utf8');

function stubBadge() {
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

function stubSection(badge) {
  return {
    querySelector(sel) { return sel === '.Joined-members-count' ? badge : null; },
  };
}

test('joined-member count normalizes untrusted values', () => {
  assert.equal(normalizeJoinMemberCount(3), 3);
  assert.equal(normalizeJoinMemberCount('5'), 5);
  assert.equal(normalizeJoinMemberCount(-2), 0);
  assert.equal(normalizeJoinMemberCount('nope'), 0);
  assert.equal(normalizeJoinMemberCount(undefined), 0);
  assert.equal(normalizeJoinMemberCount(2.9), 2);
  assert.equal(normalizeJoinMemberCount(Infinity), 0);
});

test('accessible name mirrors the painted count', () => {
  assert.equal(joinedMembersLabel(2), '2 joined members');
  assert.equal(joinedMembersLabel(0), '0 joined members');
  assert.equal(joinedMembersLabel('12abc'), '0 joined members');
});

test('sync paints text, name and live semantics on a retained badge', () => {
  const badge = stubBadge();
  const section = stubSection(badge);
  assert.equal(syncJoinedMembersCount(null, 1), false);
  assert.equal(syncJoinedMembersCount(section, 1), true);
  assert.equal(badge.textContent, '1');
  assert.equal(badge.getAttribute('aria-label'), '1 joined members');
  assert.equal(badge.getAttribute('role'), 'status');
  assert.equal(badge.getAttribute('aria-live'), 'polite');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');

  // Same retained node, later counts: value and name follow, none goes stale.
  syncJoinedMembersCount(section, 4);
  assert.equal(badge.textContent, '4');
  assert.equal(badge.getAttribute('aria-label'), '4 joined members');
  syncJoinedMembersCount(section, 0);
  assert.equal(badge.textContent, '0');
  assert.equal(badge.getAttribute('aria-label'), '0 joined members');
  assert.equal(syncJoinedMembersCount({ querySelector() { return null; } }, 2), false);
});

test('creation template exposes the count as a live status', () => {
  const start = SOURCE.indexOf('addJoinMemberIndicators() {');
  const end = SOURCE.indexOf('createRemoteMemberElement(', start);
  assert.ok(start >= 0 && end > start, 'joined-members builder block is present');
  const block = SOURCE.slice(start, end);
  assert.match(block, /class="count Joined-members-count" role="status" aria-live="polite" aria-atomic="true" aria-label="\$\{joinedMembersLabel\(this\.remoteUsers\.size\)\}"/);
  assert.match(block, /syncJoinedMembersCount\(existingSection, this\.remoteUsers\.size\)/);
  assert.doesNotMatch(block, /<span class="count">\$\{this\.remoteUsers\.size\}<\/span>/);
});

test('every roster update path resyncs the retained count', () => {
  assert.match(
    SOURCE,
    /import \{[\s\S]*?syncJoinedMembersCount[\s\S]*?\} from '\.\/join-member-count-aria\.js'/,
  );
  const start = SOURCE.indexOf('addJoinIndicators() {');
  const end = SOURCE.indexOf('addJoinServerBadges() {', start);
  assert.ok(start >= 0 && end > start, 'indicator update block is present');
  const block = SOURCE.slice(start, end);
  assert.match(block, /syncJoinedMembersCount\(joinedSection, this\.remoteUsers\.size\)/);
});
