/**
 * A11y regression: message video/audio had no per-media transcript affordance.
 * The client already ships a working conversation transcript export modal, so
 * media messages now expose a labelled "Show transcript" control that opens
 * that export for the media's conversation. Stash media has no conversation
 * id and therefore gets no non-functional toggle.
 *
 * Scalar / attribute assertions only -- no happy-dom DOM deep-diff (see
 * scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.sessionStorage = win.sessionStorage;

await import('../../src/js/modules/messages/message-renderer.js');
const MessageRenderer = win.MessageRenderer;
MessageRenderer.loadSecureMedia = () => {};

const CHANNEL = 'chan-media';
const state = {
  currentUser: { id: 'user-1' },
  currentChannel: { id: CHANNEL },
  messages: { [CHANNEL]: [] },
  lastRead: {},
  messagingSettings: { read_receipts_enabled: true },
};
globalThis.AppState = state;
win.AppState = state;

const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
globalThis.escapeHtml = escapeHtml;
globalThis.escapeAttribute = escapeHtml;
globalThis.getAvatarInitials = () => 'A';
globalThis.getAvatarColor = () => 'hsl(200 60% 50%)';
globalThis.formatTimestamp = () => '12:00';
globalThis.loadAvatarByUserId = () => {};
win.escapeHtml = escapeHtml;
win.escapeAttribute = escapeHtml;
win.loadAvatarByUserId = () => {};

const {
  MEDIA_TRANSCRIPT_BUTTON_CLASS,
  mediaTranscriptButtonMarkup,
  bindMediaTranscriptButtons,
} = await import('../../src/js/ui/media-transcript.js');

const render = (filename, url) => MessageRenderer.renderAttachment(filename, url, null, null);

test('video and audio attachments expose a labelled Show transcript control', () => {
  for (const [filename, url] of [
    ['clip.mp4', 'https://cdn.example/clip.mp4'],
    ['voice.mp3', 'https://cdn.example/voice.mp3'],
  ]) {
    document.body.innerHTML = render(filename, url);
    const btn = document.querySelector(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`);
    assert.ok(btn, `${filename}: transcript control exists`);
    assert.equal(btn.getAttribute('aria-label'), 'Show transcript');
    assert.equal(btn.getAttribute('title'), 'Show transcript');
    assert.equal(btn.getAttribute('type'), 'button');
    assert.equal(btn.querySelector('i.ph-closed-captioning') !== null, true, 'caption glyph present');
  }
});

test('non-media attachments do not gain a transcript control', () => {
  for (const [filename, url] of [
    ['notes.txt', 'https://cdn.example/notes.txt'],
    ['pic.png', 'https://cdn.example/pic.png'],
  ]) {
    document.body.innerHTML = render(filename, url);
    assert.equal(document.querySelector(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`), null,
      `${filename}: no transcript control`);
  }
});

test('activating the control opens the export for the media conversation', () => {
  const calls = [];
  document.body.innerHTML = `<div id="media-row">${render('clip.mp4', 'https://cdn.example/clip.mp4')}</div>`;
  const row = document.getElementById('media-row');
  const bound = bindMediaTranscriptButtons(row, () => CHANNEL, (id) => calls.push(id));
  assert.equal(bound, 1, 'one control bound');
  row.querySelector(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`).click();
  assert.equal(calls.length, 1, 'one export open');
  assert.equal(String(calls[0]), CHANNEL, 'conversation id passed to the existing export modal');
});

test('empty channel id (stash media) never opens an export', () => {
  const calls = [];
  document.body.innerHTML = `<div id="stash">${mediaTranscriptButtonMarkup()}</div>`;
  const count = bindMediaTranscriptButtons(document.getElementById('stash'), '', (id) => calls.push(id));
  assert.equal(count, 1, 'control bound');
  document.querySelector(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`).click();
  assert.equal(calls.length, 0, 'no bogus /channels/undefined export request');
});

test('re-binding a message does not stack duplicate handlers', () => {
  const calls = [];
  document.body.innerHTML = `<div id="row2">${mediaTranscriptButtonMarkup()}</div>`;
  const row = document.getElementById('row2');
  bindMediaTranscriptButtons(row, CHANNEL, (id) => calls.push(id));
  bindMediaTranscriptButtons(row, CHANNEL, (id) => calls.push(id));
  row.querySelector(`.${MEDIA_TRANSCRIPT_BUTTON_CLASS}`).click();
  assert.equal(calls.length, 1, 'exactly one export open per click');
});
