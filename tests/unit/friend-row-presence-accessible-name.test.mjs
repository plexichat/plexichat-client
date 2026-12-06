/**
 * UX sweep: the avatar presence dot in friend-sidebar rows (friends, self and
 * DM-only rows) was an otherwise empty <span class="presence-dot online">. The
 * row has no explicit aria-label, so its computed accessible name never carried
 * presence state when a peer set a custom status (the status text was then only
 * the custom text). The dot now gets role=img and a name derived solely from the
 * allowlisted presence token, which folds the state into the row's name.
 * Plain object stubs and scalar/attribute assertions only -- no happy-dom, no
 * DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  friendPresenceDotLabel,
  setFriendPresenceDotAccessibleName,
} from '../../src/js/friends/lists/presence-dot-accessible-name.js';

function fakeDot() {
  const attrs = Object.create(null);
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

function source(rel) {
  return readFileSync(new URL(rel, import.meta.url), 'utf8');
}

const FRIENDS = source('../../src/js/friends/lists/friends.js');
const SELF = source('../../src/js/friends/lists/self.js');
const EVENTS = source('../../src/js/friends/events/index.js');

test('presence label names every allowlisted state and degrades hostile input', () => {
  assert.equal(friendPresenceDotLabel('online'), 'Online');
  assert.equal(friendPresenceDotLabel('idle'), 'Idle');
  assert.equal(friendPresenceDotLabel('dnd'), 'Do Not Disturb');
  assert.equal(friendPresenceDotLabel('invisible'), 'Invisible');
  assert.equal(friendPresenceDotLabel('offline'), 'Offline');
  assert.equal(friendPresenceDotLabel('ONLINE'), 'Online');
  assert.equal(friendPresenceDotLabel('online" onmouseover="alert(1)'), 'Offline');
  assert.equal(friendPresenceDotLabel(undefined), 'Offline');
});

test('setter writes image role and a state name once, and is a no-op on repaint', () => {
  const dot = fakeDot();
  assert.equal(setFriendPresenceDotAccessibleName(dot, 'idle'), true);
  assert.equal(dot.getAttribute('role'), 'img');
  assert.equal(dot.getAttribute('aria-label'), 'Idle');
  assert.equal(dot.writes.length, 2);
  setFriendPresenceDotAccessibleName(dot, 'idle');
  assert.equal(dot.writes.length, 2, 'an unchanged state does not rewrite the name');
});

test('a presence change updates only the accessible name', () => {
  const dot = fakeDot();
  setFriendPresenceDotAccessibleName(dot, 'online');
  setFriendPresenceDotAccessibleName(dot, 'dnd');
  assert.equal(dot.getAttribute('role'), 'img');
  assert.equal(dot.getAttribute('aria-label'), 'Do Not Disturb');
  assert.equal(dot.writes.length, 3);
  assert.equal(dot.writes[1][0], 'aria-label');
  assert.equal(dot.writes[2][0], 'aria-label');
  assert.equal(dot.getAttribute('aria-live'), null, 'presence churn is not announced live');
});

test('setter rejects non-nodes without writing anything', () => {
  assert.equal(setFriendPresenceDotAccessibleName(null, 'online'), false);
  assert.equal(setFriendPresenceDotAccessibleName({}, 'online'), false);
});

test('friend, self and live-update paths all name the dot', () => {
  assert.ok(FRIENDS.includes(
    "import { setFriendPresenceDotAccessibleName } from './presence-dot-accessible-name.js';"));
  assert.ok(FRIENDS.includes(
    "setFriendPresenceDotAccessibleName(item.querySelector('.presence-dot'), presenceStatus);"));
  assert.ok(SELF.includes(
    "setFriendPresenceDotAccessibleName(item.querySelector('.presence-dot'), presenceStatus);"));
  assert.ok(EVENTS.includes(
    "import { setFriendPresenceDotAccessibleName } from '../lists/presence-dot-accessible-name.js';"));
  assert.equal(
    (EVENTS.match(/setFriendPresenceDotAccessibleName\(presenceDot, /g) || []).length,
    2,
    'both in-place presence sinks refresh the name',
  );
});
