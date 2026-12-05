/**
 * A11Y regression: role deletion used the browser-native confirm(), which the
 * app cannot label, cannot focus deterministically and cannot tie to the Delete
 * button for focus restoration. It now delegates to the shared showConfirm()
 * dialog (labelled role=dialog, Escape cancel, opener focus restore). The
 * shared dialog ignores any focusConfirm request for destructive dialogs so
 * Cancel -- not the irreversible Delete action -- holds initial focus.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ROLES = new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url);
const CONFIRM = new URL('../../src/js/ui/confirm.js', import.meta.url);
function rolesCode() { return readFileSync(ROLES, 'utf8'); }
function confirmCode() { return readFileSync(CONFIRM, 'utf8'); }

function functionBody(src, name) {
  const start = src.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must be defined`);
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail(`unterminated ${name} body`);
}

test('server-roles.js imports the shared accessible confirm dialog', () => {
  assert.match(rolesCode(),
    /import\s*\{\s*showConfirm\s*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/ui\/confirm\.js['"]/,
    'showConfirm imported from ../../../ui/confirm.js');
});

test('deleteRole no longer uses the unlabelled native confirm()', () => {
  const body = functionBody(rolesCode(), 'deleteRole');
  assert.doesNotMatch(body, /(^|[^\w.])confirm\s*\(/, 'no native confirm() call in deleteRole');
  assert.doesNotMatch(rolesCode(), /(^|[^\w.])confirm\s*\(/, 'no native confirm() remains in the module');
});

test('deleteRole delegates to a labelled destructive confirm with safe focus', () => {
  const body = functionBody(rolesCode(), 'deleteRole');
  assert.match(body, /await\s+showConfirm\s*\(/, 'delegates to the accessible dialog');
  assert.match(body, /destructive:\s*true/, 'confirm control is marked destructive');
  assert.match(body, /focusConfirm:\s*true/, 'caller requests confirm focus; the shared dialog overrides it for destructive dialogs so Cancel holds initial focus');
  assert.match(body, /confirmLabel:\s*['"]Delete role['"]/, 'explicit confirm label');
  assert.match(body, /cancelLabel:\s*['"]Cancel['"]/, 'explicit cancel label');
  assert.match(body, /if\s*\(\s*!\s*confirmed\s*\)\s*return\s*;/,
    'cancel / Escape short-circuits the deletion');
});

test('showConfirm never focuses the destructive confirm, even on opt-in', () => {
  const src = confirmCode();
  assert.match(src, /focusConfirm\s*=\s*false/, 'opt-in focus defaults to the safe action');
  assert.match(src,
    /initialFocus:\s*focusConfirm\s*&&\s*!destructive\s*\?\s*confirmButton\s*:\s*\(destructive\s*\?\s*cancelButton\s*:\s*confirmButton\)/,
    'focusConfirm opt-in is gated on !destructive; destructive dialogs focus Cancel');
});
