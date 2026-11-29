/**
 * A11y regression: the settings profile Edit dialog (#edit-modal, the Change
 * Password surface opened by showEditModal in settings/profile/edit.js) used
 * to open via a raw .hidden class toggle: no dialog role/name and no focus
 * restore on dismissal. The input was focused on open, but clicking X / Cancel
 * / the overlay or submitting dropped keyboard users on <body>. It now routes
 * open and every dismissal through the shared openModal/closeModal stack,
 * which supplies dialog semantics, a Tab trap and opener focus restore.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const EDIT = new URL('../../src/js/settings/profile/edit.js', import.meta.url);
const FORMS = new URL('../../src/js/settings/forms.js', import.meta.url);
function src(url) { return readFileSync(url, 'utf8'); }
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

test('edit.js imports the shared modal helpers', () => {
  const code = src(EDIT);
  assert.match(code, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(code, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('Change Password / Edit dialog opens through openModal so focus enters a named dialog', () => {
  const body = fnBody(src(EDIT), 'export function showEditModal(field)');
  assert.match(body, /openModal\(['"]edit-modal['"]\)/,
    'open routes through openModal (role, aria-modal, name, initial focus)');
  assert.match(body, /input\.focus\(\)/, 'the primary input still receives focus');
  assert.doesNotMatch(body, /modal\.classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('Edit dialog dismissals restore focus via closeModal', () => {
  const body = fnBody(src(EDIT), 'export async function handleEditSubmit(e)');
  const closes = body.match(/closeModal\(['"]edit-modal['"]\)/g) || [];
  assert.ok(closes.length >= 2,
    'the 2FA-password and successful-save paths both route through closeModal');
  assert.doesNotMatch(body, /getElementById\(['"]edit-modal['"]\)\?\.classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});

test('settings forms route Edit dialog X/Cancel/overlay dismissal through closeModal', () => {
  const code = src(FORMS);
  assert.match(code, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'forms.js imports closeModal from ui/modal.js');
  const body = fnBody(code, 'function requestCloseModal(modal)');
  assert.match(body, /if \(modal\.id === ['"]edit-modal['"]\) \{[^}]*closeModal\(['"]edit-modal['"]\)/,
    'the dirty-guard close path restores focus via closeModal');
  assert.doesNotMatch(body, /closeModal\(['"]edit-modal['"]\)[^}]*classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle on the Edit dialog close path');
});
