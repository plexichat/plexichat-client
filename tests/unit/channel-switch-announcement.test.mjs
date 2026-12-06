/**
 * Channel-switch screen-reader feedback: scalar/attribute assertions only.
 * Plain object stubs stand in for the DOM -- no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const {
  CHANNEL_SWITCH_LIVE_REGION_ID,
  channelSwitchAnnouncement,
  channelMentionCount,
  ensureChannelSwitchLiveRegion,
  announceChannelSwitch,
  clearChannelSwitchAnnouncement,
} = await import('../../src/js/app/channel-switch-announce.js');

function fakeElement(id) {
  const attrs = Object.create(null);
  const writes = [];
  let text = '';
  return {
    id,
    className: '',
    attrs,
    writes,
    parentNode: null,
    setAttribute(key, value) { attrs[key] = String(value); },
    getAttribute(key) {
      return Object.prototype.hasOwnProperty.call(attrs, key) ? attrs[key] : null;
    },
    get textContent() { return text; },
    set textContent(value) { text = String(value ?? ''); writes.push(text); },
  };
}

function fakeDoc() {
  const anchor = fakeElement('channel-list');
  const inserted = [];
  anchor.parentNode = { insertBefore(node, ref) { inserted.push({ node, ref }); } };
  const byId = { 'channel-list': anchor };
  return {
    inserted,
    byId,
    getElementById(id) {
      const mounted = inserted.map((entry) => entry.node).find((node) => node.id === id);
      return mounted || byId[id] || null;
    },
    createElement(tag) { const el = fakeElement(''); el.tag = tag; return el; },
  };
}

const menusSource = fs.readFileSync(
  new URL('../../src/js/modules/servers/parts/server-channels-menus.js', import.meta.url),
  'utf8');

test('announcement names the channel and its unread/mention state', () => {
  assert.equal(
    channelSwitchAnnouncement('#general', { unreadCount: 3, mentionCount: 1 }),
    'Now viewing #general. 3 unread messages. 1 mention.');
  assert.equal(
    channelSwitchAnnouncement('@alice', { unreadCount: 1, mentionCount: 2 }),
    'Now viewing @alice. 1 unread message. 2 mentions.');
  assert.equal(
    channelSwitchAnnouncement('Personal Notes', { unreadCount: 0, mentionCount: 0 }),
    'Now viewing Personal Notes. No unread messages.');
  assert.equal(
    channelSwitchAnnouncement('#x', { unreadCount: '4', mentionCount: -1 }),
    'Now viewing #x. 4 unread messages.');
  assert.equal(
    channelSwitchAnnouncement('', {}),
    'Now viewing Channel. No unread messages.');
});

test('the polite status region is created once with live-region attributes', () => {
  const doc = fakeDoc();
  const region = ensureChannelSwitchLiveRegion(doc);
  assert.equal(region.id, CHANNEL_SWITCH_LIVE_REGION_ID);
  assert.equal(region.className, 'pcx-sr-only');
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
  assert.equal(region.textContent, '');
  assert.equal(doc.inserted.length, 1);
  assert.equal(doc.inserted[0].ref.id, 'channel-list');
  assert.equal(ensureChannelSwitchLiveRegion(doc), region, 'existing region is reused');
  assert.equal(doc.inserted.length, 1);
  assert.equal(ensureChannelSwitchLiveRegion(null), null);
  assert.equal(ensureChannelSwitchLiveRegion({ getElementById: () => null }), null);
});

test('switching writes the announcement exactly once per distinct message', () => {
  const doc = fakeDoc();
  const region = ensureChannelSwitchLiveRegion(doc);
  const initial = region.writes.length;
  assert.equal(announceChannelSwitch('#general', { unreadCount: 2, mentionCount: 1 }, doc), true);
  assert.equal(region.textContent, 'Now viewing #general. 2 unread messages. 1 mention.');
  assert.equal(region.writes.length, initial + 1);
  assert.equal(announceChannelSwitch('#general', { unreadCount: 2, mentionCount: 1 }, doc), true);
  assert.equal(region.writes.length, initial + 1, 'repeated identical state is not re-announced');
  announceChannelSwitch('#random', { unreadCount: 0 }, doc);
  assert.equal(region.textContent, 'Now viewing #random. No unread messages.');
  assert.equal(region.writes.length, initial + 2);
  assert.equal(clearChannelSwitchAnnouncement(doc), true);
  assert.equal(region.textContent, '');
  assert.equal(clearChannelSwitchAnnouncement(doc), false, 'clearing twice is a no-op');
  assert.equal(announceChannelSwitch('#x', {}, null), false, 'no document, no announcement');
});

test('mention state comes from unread mention notifications for that channel', () => {
  const rows = [
    { channel_id: 7, type: 'mention', read: false },
    { channel_id: '7', type: 'mention', read: false },
    { channel_id: '7', type: 'message', read: false },
    { channel_id: '8', type: 'mention', read: false },
    { channel_id: '7', type: 'mention', read: true },
    null,
  ];
  assert.equal(channelMentionCount(7, rows), 2);
  assert.equal(channelMentionCount('8', rows), 1);
  assert.equal(channelMentionCount('9', rows), 0);
  assert.equal(channelMentionCount(7, null), 0);
});

test('selectChannel announces context and keeps exactly one focus hand-off', () => {
  assert.equal(menusSource.includes(
    "import { announceChannelSwitch, channelMentionCount } from '../../../app/channel-switch-announce.js';"), true);
  assert.equal(menusSource.includes('String(oldChannelId) !== String(AppState.currentChannel?.id)'), true);
  assert.equal(menusSource.includes('announceChannelSwitch('), true);
  assert.equal(menusSource.includes('channelMentionCount(channelId, notificationRows)'), true);
  assert.equal((menusSource.match(/focusAfterChannelSwitch\(document, fromChannelRail\);/g) || []).length, 1);
});
