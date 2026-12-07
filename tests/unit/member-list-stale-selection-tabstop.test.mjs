// Regression: a retained active member id absent from a re-rendered roster
// (server/account switch or member departure) used to resolve to -1, so every
// mounted row got tabIndex -1 and the member list had no keyboard entry point.
// Plain-stub scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  memberItemTabIndex,
  resolveMemberActiveRowIndex,
} from '../../src/js/ui/member-list-tabindex.js';

const rowsFor = (ids) => [
  { type: 'header' },
  ...ids.map((id) => ({ type: 'member', member: { user_id: id } })),
];
const idOf = (member) => String(member?.user_id ?? member?.id ?? '');

test('an active id still present in the roster resolves to that row', () => {
  const rows = rowsFor(['a', 'b', 'c']);
  assert.equal(resolveMemberActiveRowIndex(rows, 'b', idOf), 2);
  assert.equal(memberItemTabIndex(true), 0);
});

test('null active id defaults to the first member row', () => {
  const rows = rowsFor(['a', 'b']);
  assert.equal(resolveMemberActiveRowIndex(rows, null, idOf), 1);
});

test('a stale id from a previous server falls back to the first member row, not -1', () => {
  const rows = rowsFor(['x', 'y']); // 'gone' from the old server is absent
  const index = resolveMemberActiveRowIndex(rows, 'gone', idOf);
  assert.equal(index, 1);
  assert.equal(index >= 0, true, 'a tab-stop target always exists');
  assert.equal(memberItemTabIndex(index === 1), 0, 'exactly one Tab stop survives');
  assert.equal(memberItemTabIndex(index === 0), -1);
});

test('a roster with no member rows still yields -1 (nothing to focus)', () => {
  assert.equal(resolveMemberActiveRowIndex([{ type: 'header' }], 'gone', idOf), -1);
});

test('members.js render path uses the stale-safe resolver', () => {
  const src = readFileSync(new URL(
    '../../src/js/members.js', import.meta.url), 'utf8');
  assert.equal(src.includes(
    "import { resolveMemberActiveRowIndex } from './ui/member-list-tabindex.js';"), true,
    'resolver is imported');
  assert.equal(src.includes(
    'const activeRowIndex = resolveMemberActiveRowIndex(rows, activeMemberId, memberRowId);'), true,
    'render derives the active flag through the stale-safe resolver');
  assert.equal(src.includes('rowIndexById.get(row) === activeRowIndex,'), true,
    'createItem still receives the resolved active index');
});
