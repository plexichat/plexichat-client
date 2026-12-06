/**
 * A11y regression: the Manage Roles dialog (#member-roles-modal, built by
 * openMemberRolesModal() in members.js) used to open by raw hidden/class
 * manipulation - no dialog role, no aria-modal, no focus move into it, and no
 * focus restore on dismissal. Keyboard / screen-reader users were stranded on
 * <body>. It now routes through the shared openModal/closeModal stack, which
 * supplies dialog semantics, initial focus, a Tab trap and opener focus
 * restore. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/members.js', import.meta.url);
function code() { return readFileSync(SRC, 'utf8'); }

function functionBody(name) {
  const src = code();
  const at = src.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} must be defined`);
  const brace = src.indexOf('{', at);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail(`unterminated ${name} function`);
}

test('members.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"][^'"]*ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('Manage Roles dialog opens through openModal so focus enters the dialog', () => {
  const body = functionBody('openMemberRolesModal');
  assert.match(body, /openModal\(['"]member-roles-modal['"]\)/,
    'open routes through openModal (role, aria-modal, labelledby, initial focus)');
  assert.doesNotMatch(body, /modal\.classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('Manage Roles dialog dismissals restore focus via closeModal', () => {
  const closes = code().match(/closeModal\(['"]member-roles-modal['"]\)/g) || [];
  assert.ok(closes.length >= 2,
    'overlay and close/Done buttons both route through closeModal');
  const body = functionBody('openMemberRolesModal');
  assert.doesNotMatch(body, /modal\.classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});
