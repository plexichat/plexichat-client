// A11y regression (WCAG 4.1.3 Status Messages): the server sticker-settings
// panel wrote a failed async getServerStickers() result into a plain inline
// <div class="error-message">Failed to load stickers</div> with no role=alert
// and no aria-live, so screen readers were never told the async load failed.
// The inline error now carries alert live-region semantics. Scalar / attribute
// assertions on raw source bytes; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  process.env.PLEXICHAT_SERVER_EXTRAS_JS
    || new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url),
  'utf8',
);

function stickerErrorLine() {
  const line = src.split('\n').find((l) => l.includes('Failed to load stickers'));
  assert.ok(line, 'the inline "Failed to load stickers" feedback node must exist');
  return line;
}

test('failed sticker load is announced as an assertive alert', () => {
  const line = stickerErrorLine();
  assert.match(line, /role="alert"/, 'error node must be an alert region');
  assert.match(line, /aria-live="assertive"/, 'error node must be announced assertively');
  assert.doesNotMatch(line, /aria-live="off"/, 'the live region must not be silenced');
});

test('the error node has exactly one role and one aria-live', () => {
  const line = stickerErrorLine();
  assert.equal((line.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((line.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the announced node is feedback for the async sticker-list fetch', () => {
  assert.match(src, /const result = await PlexiAPI\.getServerStickers\(serverId\)/,
    'the sticker list load is an async round-trip');
  assert.match(src, /if \(result\.error\) \{[\s\S]*?Failed to load stickers/,
    'the async error branch writes the announced inline node');
});
