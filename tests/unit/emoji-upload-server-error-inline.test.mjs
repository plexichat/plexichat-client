/**
 * UX regression (WCAG 3.3.1 / 4.1.2): the server custom-emoji upload form has
 * an inline, field-linked #emoji-upload-error region (role=alert), but only the
 * local oversized-file check ever wrote to it. A rejection from the actual
 * upload -- duplicate name, invalid/empty name, unsupported image, transport
 * error -- was announced only through a transient toast, leaving the hidden
 * file picker unflagged and unlinked and the visible Upload Emoji button
 * focused nowhere in particular.
 *
 * Scalar source assertions only; no happy-dom DOM deep-diff. These assertions
 * fail against the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  process.env.PLEXICHAT_EMOJI_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

function emojiChangeBody() {
  const start = src.indexOf("emojiInput?.addEventListener('change'");
  assert.ok(start >= 0, 'the emoji upload change handler must exist');
  const end = src.indexOf('// Sticker upload button', start);
  assert.ok(end > start, 'the emoji handler must end before the sticker handler');
  return src.slice(start, end);
}

/** The branch that runs when PlexiAPI.createEmoji rejects the upload. */
function createEmojiErrorBranch() {
  const body = emojiChangeBody();
  const start = body.indexOf('const result = await PlexiAPI.createEmoji');
  assert.ok(start >= 0, 'the emoji upload must await PlexiAPI.createEmoji');
  const end = body.indexOf('} else {', start);
  assert.ok(end > start, 'the createEmoji result must branch on result.error');
  return body.slice(start, end);
}

test('a rejected emoji upload is surfaced in the inline, field-linked error', () => {
  const branch = createEmojiErrorBranch();
  assert.match(
    branch,
    /flagFieldError\(\s*'emoji-upload-input',\s*'emoji-upload-error',\s*message\s*\)/,
    'a server-rejected upload must flag the picker and link the visible inline error',
  );
});

test('the rejected upload hands focus to the visible picker button', () => {
  const branch = createEmojiErrorBranch();
  assert.match(
    branch,
    /modal\.querySelector\('#upload-emoji-btn'\)\?\.focus\(\)/,
    'the visually hidden picker must hand focus to its visible proxy',
  );
});

test('the inline reason names the file and keeps a safe fallback', () => {
  const branch = createEmojiErrorBranch();
  assert.match(branch, /file\.name/, 'the failing file must be named');
  assert.match(branch, /result\.error\.message/, 'the server reason must be kept');
  assert.match(branch, /'request failed'/, 'a missing server reason must not render as undefined');
  assert.match(
    branch,
    /window\.showToast\(message,\s*'error'\)/,
    'the assertive toast is kept alongside the inline error',
  );
});
