/**
 * A11y regression: the Create/Edit Role dialog (#role-modal, built in
 * createRoleModal() and opened by openCreateRoleModal/openEditRoleModal)
 * opened via a raw .hidden class toggle: no dialog role, no aria-modal, no
 * focus move into it and no focus restore on dismissal. It now routes through
 * the shared openModal/closeModal stack, which supplies dialog semantics,
 * initial focus, a Tab trap and opener focus restore. Scalar / attribute
 * assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url);
function code() { return readFileSync(SRC, 'utf8'); }

function functionBody(name) {
  const src = code();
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

test('server-roles.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/ui\/modal\.js['"]/,
    'openModal imported from ../../../ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/ui\/modal\.js['"]/,
    'closeModal imported from ../../../ui/modal.js');
});

test('role modal opens through openModal so focus enters the dialog', () => {
  for (const name of ['openCreateRoleModal', 'openEditRoleModal']) {
    const body = functionBody(name);
    assert.match(body, /openModal\(['"]role-modal['"]\)/, `${name} routes open through openModal`);
    assert.doesNotMatch(body, /modal\.classList\.remove\(['"]hidden['"]\)/,
      `${name} has no raw hidden toggle that skips focus management`);
  }
});

test('role modal dismissals restore focus via closeModal', () => {
  const body = functionBody('createRoleModal');
  const closes = body.match(/closeModal\(['"]role-modal['"]\)/g) || [];
  assert.ok(closes.length >= 3,
    'overlay, close/cancel buttons and successful submit all route through closeModal');
  assert.doesNotMatch(body, /modal\.classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
  assert.doesNotMatch(code(), /modal\.classList\.(add|remove)\(['"]hidden['"]\)/,
    'no raw modal visibility toggles remain anywhere in the module');
});
