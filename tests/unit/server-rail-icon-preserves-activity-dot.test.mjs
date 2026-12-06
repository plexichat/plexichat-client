// Regression: the server rail's unread dot disappears when the server icon
// finishes loading.
//
// `updateServerIcon()` (parts/server-list.js) paints a server icon
// asynchronously: it starts an `Image()` load and, on success, replaces the
// tile's contents with the background image. The unread path appends a
// `.activity-dot` child to that same tile while the load is in flight
// (`renderServerList()` appends it right after starting the load, and a
// gateway `markServerActivity()` can append it at any time). The old handler
// ran `item.textContent = ''`, which deleted the dot element while leaving the
// `has-activity` class in place -- so the unread cue vanished permanently (the
// next render sees the class and never re-adds the dot).
//
// Assertions are scalar / boolean facts about classes, attributes and child
// presence -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.history = { pushState() {} };
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};
globalThis.loadMembers = async () => {};
globalThis.autoOpenLastChat = async () => {};
globalThis.renderSkeletonChannels = () => '';
globalThis.loadMessages = async () => {};
globalThis.PlexiAPI = {};
window.showToast = () => {};
window.hasPermission = () => false;
window.MobileManager = { updateActiveNav() {} };
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;

await import('../../src/js/ui/dom-loading.js');
// Import the parts entry that pulls the server-list <-> server-unread-create
// cycle in its stable evaluation order, then read the exported painter.
await import('../../src/js/modules/servers/parts/server-unread-create.js');
const { updateServerIcon } = await import(
  '../../src/js/modules/servers/parts/server-list.js'
);

globalThis.getServerIconUrl = () => 'https://plexichat.example/api/v1/avatars/servers/42';

// Controllable Image: the test decides when the icon load settles.
let lastImage = null;
class ControlledImage {
  constructor() {
    this.onload = null;
    this.onerror = null;
    this.crossOrigin = null;
    this._src = '';
    lastImage = this;
  }
  set src(value) { this._src = value; }
  get src() { return this._src; }
}
globalThis.Image = ControlledImage;

function tileWithDot() {
  const item = document.createElement('div');
  item.className = 'server-item has-activity';
  item.setAttribute('data-server-id', '42');
  const dot = document.createElement('div');
  dot.className = 'activity-dot';
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', 'Unread messages');
  item.appendChild(dot);
  document.body.appendChild(item);
  return item;
}

test('a successful icon load keeps the unread activity dot on the rail tile', () => {
  lastImage = null;
  const item = tileWithDot();

  updateServerIcon(item, { id: '42', name: 'Server', icon_url: '/api/v1/avatars/servers/42' });
  assert.equal(lastImage !== null, true, 'an Image load was started for the icon');
  lastImage.onload();

  assert.equal(item.querySelector('.activity-dot') !== null, true,
    'the unread dot must survive the icon load');
  assert.equal(item.classList.contains('has-icon'), true,
    'the loaded icon state is still applied');
  assert.match(item.style.backgroundImage, /avatars\/servers\/42/,
    'the icon background is painted');
});

test('a failed icon load keeps the unread activity dot next to the fallback initial', () => {
  lastImage = null;
  const item = tileWithDot();

  updateServerIcon(item, { id: '42', name: 'Server', icon_url: '/api/v1/avatars/servers/42' });
  lastImage.onerror();

  assert.equal(item.querySelector('.activity-dot') !== null, true,
    'the unread dot must survive the failed icon load');
  assert.equal(item.textContent.startsWith('S'), true,
    'the initial-letter fallback is still painted');
});
