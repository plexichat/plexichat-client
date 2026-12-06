// Boot: init() paints a shimmer into #channel-list while the first channel
// load is in flight. That state was purely visual -- the list had aria-live
// but no aria-busy, so assistive tech never learned it was loading. The fix
// marks the list busy with the shimmer and clears it when renderChannelList
// paints real rows (or a retry panel). Scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const INIT_URL = new URL('../../src/js/app/init.js', import.meta.url);

test('boot channel-list skeleton marks the list busy', () => {
  const src = readFileSync(INIT_URL, 'utf8');
  assert.equal(
    /channelList\.setAttribute\(\s*['"]aria-busy['"]\s*,\s*['"]true['"]\s*\)/.test(src),
    true,
    'init.js must set aria-busy=true on #channel-list when it paints the boot skeleton',
  );
  assert.equal(
    /channelList\.innerHTML\s*=\s*window\.renderSkeletonChannels\(/.test(src),
    true,
    'the boot skeleton is still painted into #channel-list',
  );
});

// Attribute-level check that real channel rows release the busy flag.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const list = window.document.createElement('div');
list.id = 'channel-list';
window.document.body.appendChild(list);
// Simulate the state left by the boot skeleton.
list.setAttribute('aria-busy', 'true');

globalThis.renderSkeletonChannels = () => '<div class="skeleton skeleton-channel-row"></div>';
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};

globalThis.AppState = {
  channels: { 'srv-boot': [{ id: 'c-general', name: 'general', channel_type: 'text' }] },
  unreadCounts: {},
  currentChannel: null,
  currentUser: { id: 'user-1' },
  messages: {},
  permissions: {},
  servers: [],
  members: {},
};
window.AppState = globalThis.AppState;
window.selectChannel = () => {};
window.showToast = () => {};
window.hasPermission = () => false;

await import('../../src/js/ui/dom-loading.js');
const { renderChannelList } = await import('../../src/js/modules/servers/parts/server-list.js');

test('renderChannelList releases the boot busy flag when real rows are painted', () => {
  renderChannelList('srv-boot');

  assert.equal(
    list.querySelectorAll('.channel-item').length > 0,
    true,
    'real channel rows replace the shimmer',
  );
  assert.equal(
    list.getAttribute('aria-busy'),
    'false',
    'the list must no longer be busy once real channels are rendered',
  );
});
