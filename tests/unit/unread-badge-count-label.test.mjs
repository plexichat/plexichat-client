// Usability regression: the channel unread badge caps its visible label at
// "99+". Before this fix the markup carried no explanation of what "99+" meant
// or how many unread messages actually existed, so neither a sighted user
// (hover tooltip) nor an assistive-technology user (accessible name) could
// find the real count. Assertions are scalar/boolean only.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getUnreadBadgeHtml,
  invalidateUnreadBadgeMemo,
} from '../../src/js/unread-badge-memo.js';

function badge(rawCount) {
  invalidateUnreadBadgeMemo();
  return getUnreadBadgeHtml(rawCount);
}

test('capped badge exposes the exact unread count in title and aria-label', () => {
  const html = badge(250);
  assert.equal(html.includes('99+'), true, 'visible label stays capped');
  assert.equal(html.includes('250'), true, 'exact count is present in markup');
  assert.equal(/title="[^"]*250/.test(html), true,
    'title explains the exact count behind 99+');
  assert.equal(/aria-label="[^"]*250/.test(html), true,
    'accessible name explains the exact count behind 99+');
});

test('uncapped badge labels the number as unread messages', () => {
  const html = badge(3);
  assert.equal(html.includes('3 unread'), true,
    'label names the count as unread messages');
});
