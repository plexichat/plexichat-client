/**
 * A11y regression: the "Convert to artifact" confirmation dialog
 * (#convert-to-edit-modal, opened by MessageActions.showConvertToEditModal in
 * src/js/modules/messages/message-actions.js) used to open and dismiss via a
 * raw `.hidden` class toggle: no focus move into the named dialog and no focus
 * restore to the opener on dismissal. It now routes through the shared
 * openModal/closeModal stack. Scalar / attribute assertions only; no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/messages/message-actions.js', import.meta.url);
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

test('message-actions.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('Convert-to-edit dialog opens through openModal so focus enters the named dialog', () => {
  const body = fnBody(code(), 'showConvertToEditModal(message, attachment, attachmentId) {');
  assert.match(body, /openModal\(['"]convert-to-edit-modal['"]\)/,
    'open routes through openModal (role, aria-modal, name, initial focus, Tab trap)');
  assert.doesNotMatch(body, /modal\.classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('Convert-to-edit dialog dismissal restores focus via closeModal', () => {
  const body = fnBody(code(), 'function hideConvertModal()');
  assert.match(body, /closeModal\(['"]convert-to-edit-modal['"]\)/,
    'dismissal routes through closeModal (focus restore to opener)');
  assert.doesNotMatch(body, /classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});
