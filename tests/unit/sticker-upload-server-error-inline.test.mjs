/**
 * UX regression (WCAG 3.3.1 / 4.1.2): the server sticker upload form has an
 * inline, field-linked #sticker-upload-error region (role=alert), but only the
 * local oversized-file check ever wrote to it. A rejection from the actual
 * upload -- duplicate name, invalid/empty name, unsupported image, transport
 * error -- was announced only through a transient toast, leaving the hidden
 * file picker unflagged and unlinked and the visible Upload Sticker button
 * focused nowhere in particular. The sibling emoji upload already routes its
 * server rejection through the same helper.
 *
 * Scalar source assertions only; no happy-dom DOM deep-diff. These assertions
 * fail against the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(
  process.env.PLEXICHAT_STICKER_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

function stickerChangeBody() {
  const start = src.indexOf("stickerInput?.addEventListener('change'");
  assert.ok(start >= 0, 'the sticker upload change handler must exist');
  const end = src.indexOf("modal.querySelector('#create-webhook-btn')", start);
  assert.ok(end > start, 'the sticker handler must end before the webhook handler');
  return src.slice(start, end);
}

/** The branch that runs when PlexiAPI.createSticker rejects the upload. */
function createStickerErrorBranch() {
  const body = stickerChangeBody();
  const start = body.indexOf('const result = await PlexiAPI.createSticker');
  assert.ok(start >= 0, 'the sticker upload must await PlexiAPI.createSticker');
  const end = body.indexOf('} else {', start);
  assert.ok(end > start, 'the createSticker result must branch on result.error');
  return body.slice(start, end);
}

test('a rejected sticker upload is surfaced in the inline, field-linked error', () => {
  const branch = createStickerErrorBranch();
  assert.match(
    branch,
    /flagFieldError\(\s*'sticker-upload-input',\s*'sticker-upload-error',\s*message\s*\)/,
    'a server-rejected upload must flag the picker and link the visible inline error',
  );
});

test('the rejected sticker upload hands focus to the visible picker button', () => {
  const branch = createStickerErrorBranch();
  assert.match(
    branch,
    /modal\.querySelector\('#upload-sticker-btn'\)\?\.focus\(\)/,
    'the visually hidden picker must hand focus to its visible proxy',
  );
});

test('the inline sticker reason names the file and keeps a safe fallback', () => {
  const branch = createStickerErrorBranch();
  assert.match(branch, /file\.name/, 'the failing file must be named');
  assert.match(branch, /result\.error\.message/, 'the server reason must be kept');
  assert.match(branch, /'request failed'/, 'a missing server reason must not render as undefined');
  assert.match(
    branch,
    /window\.showToast\(message,\s*'error'\)/,
    'the assertive toast is kept alongside the inline error',
  );
});
