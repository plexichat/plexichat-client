/**
 * UX sweep: channel rows are role=button with a static aria-label, and an
 * explicit name on the row overrides the unread badge's own name for assistive
 * tech. A screen-reader user browsing the rail heard only "text channel
 * general" - no unread count and no mention count. The row name now carries the
 * full state ("3 unread messages, 1 mention"). Mentions live in that static
 * name, not a live region, so a burst of badge repaints does not re-announce
 * them. Plain object stubs and scalar/attribute assertions only (no happy-dom,
 * no DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  channelStateLabel,
  setChannelRowAccessibleLabel,
} from '../../src/js/channel-row-accessible-label.js';

function fakeRow(base = 'text channel general') {
  const attrs = Object.create(null);
  attrs['aria-label'] = base;
  const writes = [];
  return {
    attrs,
    writes,
    getAttribute(key) {
      return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null;
    },
    setAttribute(key, value) { attrs[key] = String(value); writes.push([key, String(value)]); },
  };
}

const refreshSource = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-unread-create.js', import.meta.url),
  'utf8',
);

test('state label names unread and mention counts with correct pluralization', () => {
  assert.equal(channelStateLabel(3, 1), '3 unread messages, 1 mention');
  assert.equal(channelStateLabel(1, 2), '1 unread message, 2 mentions');
  assert.equal(channelStateLabel(5, 0), '5 unread messages');
  assert.equal(channelStateLabel(0, 1), '1 mention', 'muted channels with mentions still expose them');
  assert.equal(channelStateLabel(0, 0), '');
});

test('hostile counts are coerced and cannot inject markup into the name', () => {
  assert.equal(channelStateLabel('<img src=x onerror=alert(1)>', '<b>x</b>'), '');
  assert.equal(channelStateLabel(-3, -1), '');
  assert.equal(channelStateLabel('4', '2'), '4 unread messages, 2 mentions');
});

test('row keeps its channel identity and appends the full state only once', () => {
  const row = fakeRow();
  assert.equal(setChannelRowAccessibleLabel(row, 3, 1), true);
  assert.equal(row.getAttribute('aria-label'),
    'text channel general, 3 unread messages, 1 mention');
  assert.equal(row.writes.length, 1);
  setChannelRowAccessibleLabel(row, 3, 1);
  assert.equal(row.getAttribute('aria-label'),
    'text channel general, 3 unread messages, 1 mention');
  assert.equal(row.writes.length, 1, 'a no-op repaint does not rewrite the label');
});

test('clearing unread restores the base label; mention-only state is preserved', () => {
  const row = fakeRow('dm channel @alice');
  setChannelRowAccessibleLabel(row, 4, 2);
  assert.equal(row.getAttribute('aria-label'),
    'dm channel @alice, 4 unread messages, 2 mentions');
  setChannelRowAccessibleLabel(row, 0, 0);
  assert.equal(row.getAttribute('aria-label'), 'dm channel @alice');
  setChannelRowAccessibleLabel(row, 0, 1);
  assert.equal(row.getAttribute('aria-label'), 'dm channel @alice, 1 mention');
});

test('row label adds no live-region semantics, so mentions are not flooded', () => {
  const row = fakeRow();
  assert.equal(setChannelRowAccessibleLabel(row, 3, 1), true);
  assert.equal(row.writes.length, 1);
  assert.equal(row.writes[0][0], 'aria-label', 'only the accessible name is written');
  assert.equal(row.getAttribute('aria-live'), null);
  assert.equal(row.getAttribute('role'), null);
  assert.equal(setChannelRowAccessibleLabel(null, 1, 1), false);
  assert.equal(setChannelRowAccessibleLabel({}, 1, 1), false);
});

test('unread refresh wires unread counts and unread mentions into every row', () => {
  assert.equal(refreshSource.includes(
    "import { channelMentionCount } from '../../../app/channel-switch-announce.js';"), true);
  assert.equal(refreshSource.includes(
    "import { setChannelRowAccessibleLabel } from '../../../channel-row-accessible-label.js';"), true);
  assert.equal(refreshSource.includes(
    'setChannelRowAccessibleLabel(item, count, channelMentionCount(channelId, notificationRows));'), true);
  assert.equal(refreshSource.includes(
    'setChannelRowAccessibleLabel(item, 0, channelMentionCount(channelId, notificationRows));'), true);
});
