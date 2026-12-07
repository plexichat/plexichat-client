/**
 * A11y regression: the avatar editor dialog (#avatar-preview-modal, opened by
 * showAvatarPreviewModal in settings/profile/index.js) used to open via a raw
 * .hidden class toggle: no dialog role/name, no focus move into it and no
 * focus restore on dismissal. Keyboard / screen-reader users were stranded on
 * <body>. It now routes through the shared openModal/closeModal stack, which
 * supplies dialog semantics, initial focus, a Tab trap and opener focus
 * restore. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/settings/profile/index.js', import.meta.url);
function code() { return readFileSync(SRC, 'utf8'); }

function fnBody(code, signature) {
  const at = code.indexOf(signature);
  assert.notEqual(at, -1, `${signature} must be defined`);
  const brace = code.indexOf('{', at);
  let depth = 0;
  for (let i = brace; i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}') {
      depth--;
      if (depth === 0) return code.slice(brace, i + 1);
    }
  }
  assert.fail(`unterminated ${signature}`);
}

test('settings/profile/index.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('Avatar editor dialog opens through openModal so focus enters a named dialog', () => {
  const body = fnBody(code(), 'export function showAvatarPreviewModal(file)');
  assert.match(body, /openModal\(['"]avatar-preview-modal['"]\)/,
    'open routes through openModal (role, aria-modal, name, initial focus)');
  assert.doesNotMatch(body, /modal\.classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('Avatar editor dismissals restore focus via closeModal', () => {
  const body = fnBody(code(), 'export function showAvatarPreviewModal(file)');
  const closes = body.match(/closeModal\(['"]avatar-preview-modal['"]\)/g) || [];
  assert.ok(closes.length >= 3,
    'overlay, close buttons and successful-upload paths all route through closeModal');
  assert.doesNotMatch(body, /modal\.classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});
