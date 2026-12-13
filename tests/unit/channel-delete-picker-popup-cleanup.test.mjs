/**
 * Regression: emoji/sticker pickers and the context menu survived deletion
 * of the open channel (and a same-tab account switch).
 *
 * The suggestion-popup fix hides @mention/slash on channel deletion, but
 * the picker elements (#emoji-picker / #sticker-picker) live at body level,
 * outside the composer container that handleChannelDelete hides: an open
 * picker floated over the Welcome screen with a callback still appending
 * to the shared composer, and an open context menu kept handlers for the
 * deleted channel's rows. Two pending-show paths also resurrected them
 * after a hide(): the lazy adapters' chunk load (hide() was a no-op while
 * the chunk was in flight, then .then(show) opened anyway) and pickers.js
 * show(), which defers removing 'hidden' to requestAnimationFrame with no
 * cancellation. Account-switch reconciliation (clearInMemoryUserState)
 * hid none of these either.
 *
 * Functional: drives the real handleChannelDelete with hide() spies, the
 * real lazy adapters with a pending chunk load, and the real pickers with
 * a stubbed rAF queue. Scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.renderChannelList = () => {};

// Deterministic rAF queue: cancelAnimationFrame removes the queued frame.
const frames = [];
const cancelledFrames = [];
globalThis.requestAnimationFrame = (cb) => {
  frames.push(cb);
  return frames.length;
};
globalThis.cancelAnimationFrame = (id) => {
  cancelledFrames.push(id);
  if (frames[id - 1]) frames[id - 1] = null;
};
function flushFrames() {
  const queued = frames.splice(0, frames.length);
  for (const cb of queued) if (cb) cb();
}

window.document.body.innerHTML =
  '<div id="welcome-screen" class="hidden"></div>' +
  '<div id="messages-list"></div>' +
  '<div id="message-input-container"></div>' +
  '<h1 id="content-title"></h1>' +
  '<div id="emoji-picker" class="emoji-picker hidden"></div>' +
  '<div id="sticker-picker" class="emoji-picker hidden"></div>';

await import('../../src/js/channels.js');
const pickers = await import('../../src/js/ui/pickers.js');
const lazyPickers = await import('../../src/js/ui/lazy-pickers.js');
const { EmojiPicker, StickerPicker } = pickers;

let hides = null;
function installHideSpies() {
  hides = { emoji: 0, sticker: 0, context: 0 };
  window.EmojiPicker = { hide() { hides.emoji += 1; } };
  window.StickerPicker = { hide() { hides.sticker += 1; } };
  window.ContextMenu = { hide() { hides.context += 1; } };
  window.MentionAutocomplete = { hide() {} };
  window.SlashCommands = { hide() {} };
}

function harness(currentChannel) {
  installHideSpies();
  globalThis.AppState = {
    channels: { s1: [{ id: 'c1' }, { id: 'c2' }] },
    currentServer: { id: 's1' },
    currentChannel,
  };
}

test('deleting the open channel dismisses pickers and context menu', () => {
  harness({ id: 'c1' });

  window.handleChannelDelete({ id: 'c1', server_id: 's1' });

  assert.equal(AppState.currentChannel, null, 'the deleted channel is no longer current');
  assert.equal(hides.emoji, 1, 'emoji picker hidden so its callback cannot write into the hidden composer');
  assert.equal(hides.sticker, 1, 'sticker picker hidden so it cannot float over Welcome');
  assert.equal(hides.context, 1, 'context menu hidden so deleted-channel handlers cannot fire');
});

test('deleting a channel that is not open leaves the popups alone', () => {
  harness({ id: 'c2' });

  window.handleChannelDelete({ id: 'c1', server_id: 's1' });

  assert.equal(AppState.currentChannel?.id, 'c2', 'the open channel is untouched');
  assert.equal(hides.emoji, 0, 'an open emoji picker in the current channel stays open');
  assert.equal(hides.sticker, 0, 'an open sticker picker in the current channel stays open');
  assert.equal(hides.context, 0, 'an open context menu in the current channel stays open');
});

test('a lazy picker show pending its chunk load is suppressed by hide()', async () => {
  EmojiPicker.element = null;
  StickerPicker.element = null;

  const pending = lazyPickers.EmojiPicker.show(10, 400, () => {});
  assert.equal(EmojiPicker.element, null, 'chunk not loaded yet: real picker untouched');

  lazyPickers.EmojiPicker.hide();
  await pending;
  flushFrames();

  assert.equal(
    EmojiPicker.element === null || EmojiPicker.element.classList.contains('hidden'),
    true,
    'the pending show did not resurrect the picker after hide()',
  );
  assert.equal(EmojiPicker.callback, null, 'no stale selection callback survives');

  // A show issued after the hide is a fresh open and still works.
  await lazyPickers.EmojiPicker.show(10, 400, () => {});
  flushFrames();
  assert.equal(EmojiPicker.element?.classList.contains('hidden'), false,
    'a show issued after hide() still opens the picker');
  EmojiPicker.hide();
});

test('EmojiPicker.hide() cancels a show() frame that has not fired', () => {
  cancelledFrames.length = 0;
  frames.length = 0;

  EmojiPicker.show(10, 400, () => {});
  const frameId = frames.length;
  assert.equal(frameId > 0, true, 'show() armed a frame');

  EmojiPicker.hide();
  assert.equal(cancelledFrames.includes(frameId), true,
    'hide() cancelled the pending show frame');
  flushFrames();
  assert.equal(EmojiPicker.element.classList.contains('hidden'), true,
    'the cancelled frame cannot unhide the picker over Welcome');
  assert.equal(EmojiPicker.callback, null, 'selection callback cleared');

  // Positive control: an uncancelled frame still opens the picker.
  EmojiPicker.show(10, 400, () => {});
  flushFrames();
  assert.equal(EmojiPicker.element.classList.contains('hidden'), false,
    'a frame that fires normally still opens the picker');
  EmojiPicker.hide();
});

test('StickerPicker.hide() cancels a show() frame that has not fired', () => {
  cancelledFrames.length = 0;
  frames.length = 0;

  StickerPicker.show(10, 400, () => {});
  const frameId = frames.length;
  assert.equal(frameId > 0, true, 'show() armed a frame');

  StickerPicker.hide();
  assert.equal(cancelledFrames.includes(frameId), true,
    'hide() cancelled the pending show frame');
  flushFrames();
  assert.equal(StickerPicker.element.classList.contains('hidden'), true,
    'the cancelled frame cannot unhide the sticker picker');
  assert.equal(StickerPicker.callback, null, 'selection callback cleared');
});

test('account-switch reconciliation dismisses the same popups', () => {
  const lifecycleSrc = fs.readFileSync(
    new URL('../../src/js/app/lifecycle.js', import.meta.url), 'utf8',
  );

  const seamAt = lifecycleSrc.indexOf('function clearInMemoryUserState()');
  assert.notEqual(seamAt, -1, 'the account-switch seam exists');

  for (const name of ['EmojiPicker', 'StickerPicker', 'ContextMenu', 'MentionAutocomplete', 'SlashCommands']) {
    const hideAt = lifecycleSrc.indexOf(`globalThis.window?.${name}?.hide?.()`, seamAt);
    assert.notEqual(hideAt, -1, `account switch hides ${name} so no previous-account popup survives`);
  }
});
