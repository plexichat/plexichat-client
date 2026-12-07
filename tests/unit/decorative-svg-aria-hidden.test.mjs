/**
 * A11y regression: decorative, unnamed SVG icons must be hidden from assistive
 * technology. Scalar source/attribute assertions only -- no happy-dom DOM
 * construction or deep-diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function src(rel) {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
}

function count(hay, needle) {
  return hay.split(needle).length - 1;
}

function tagAfter(text, marker) {
  const m = text.indexOf(marker);
  assert.notEqual(m, -1, `marker not found in source: ${marker}`);
  const s = text.indexOf('<svg', m);
  assert.notEqual(s, -1, `no <svg after marker: ${marker}`);
  const e = text.indexOf('>', s);
  assert.notEqual(e, -1, `unterminated <svg after marker: ${marker}`);
  return text.slice(s, e + 1);
}

function assertHidden(tag, label) {
  assert.match(tag, /aria-hidden="true"/, `${label} must be aria-hidden`);
  assert.ok(!/aria-hidden[^>]*aria-hidden/.test(tag), `${label} must not duplicate aria-hidden`);
}

test('plexisum sparklines: all four decorative SVGs are aria-hidden', () => {
  const text = src('src/js/suite/apps/plexisum/sparklines.js');
  assert.equal(count(text, '<svg class="plexisum-sparkline"'), 4, 'four sparkline SVGs expected');
  assert.equal(count(text, '<svg class="plexisum-sparkline" aria-hidden="true"'), 4);
  for (const tag of text.match(/<svg\b[^>]*>/g) || []) assertHidden(tag, 'sparkline');
});

test('message renderer: four unnamed decorative SVGs are aria-hidden', () => {
  const text = src('src/js/modules/messages/message-renderer.js');
  const markers = [
    '<div class="audio-icon">',
    '<div class="text-preview-header">',
    'class="pdf-icon clickable-pdf"',
    'class="attachment-download">',
  ];
  for (const marker of markers) assertHidden(tagAfter(text, marker), marker);
  assert.equal(count(text, '<svg aria-hidden="true"'), 4, 'exactly four decorated SVGs');
  assert.equal(count(text, '<svg'), 10, 'SVG count unchanged');
});

test('passkey list: decorative key icon is aria-hidden', () => {
  const text = src('src/js/modules/settings/settings-sessions.js');
  assertHidden(tagAfter(text, '<div class="passkey-icon">'), 'passkey icon');
});

test('server home item: decorative home icon is aria-hidden', () => {
  const text = src('src/js/modules/servers/server-ui.js');
  assertHidden(tagAfter(text, 'homeItem.innerHTML ='), 'home icon');
});

test('composer attachment: decorative file icon is aria-hidden', () => {
  const text = src('src/js/app/attachments.js');
  assertHidden(tagAfter(text, '<div class="file-icon">'), 'file icon');
});

test('channel sidebar: decorative channel and add-channel icons are aria-hidden', () => {
  const text = src('src/js/modules/servers/channels.js');
  // The add-channel button and every channel row are already named (the row
  // carries aria-label "<type> channel <name>"), so their glyphs are purely
  // decorative and must not be exposed to assistive technology.
  assertHidden(tagAfter(text, 'class="add-channel-btn"'), 'add-channel icon');
  assertHidden(tagAfter(text, 'const icon = isVoice'), 'voice channel icon');
  assert.equal(count(text, '<svg'), 3, 'three inline SVGs expected');
  assert.equal(count(text, '<svg aria-hidden="true"'), 3, 'all three are decorated');
});
