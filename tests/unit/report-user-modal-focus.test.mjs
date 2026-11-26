/**
 * A11y regression: the "Report User" dialog (#report-user-modal, built in
 * showReportUserModal()) used to open by raw hidden/class manipulation - no
 * dialog role, no aria-modal, no focus move into it, and no focus restore on
 * dismissal. Keyboard / screen-reader users were stranded on <body>. It now
 * routes through the shared openModal/closeModal stack, which supplies dialog
 * semantics, initial focus, a Tab trap and opener focus restore.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/friends/context-menu.js', import.meta.url);

function code() { return readFileSync(SRC, 'utf8'); }

function showReportUserModalBody() {
  const src = code();
  const start = src.indexOf('showReportUserModal(userId, username');
  assert.notEqual(start, -1, 'showReportUserModal must be defined');
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail('unterminated showReportUserModal method');
}

test('friends/context-menu imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"]\.\.\/ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('report user modal opens through openModal so focus enters the dialog', () => {
  const body = showReportUserModalBody();
  assert.match(body, /openModal\(['"]report-user-modal['"]\)/,
    'open routes through openModal (role, aria-modal, labelledby, initial focus)');
  assert.doesNotMatch(body, /classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('report user modal dismissals restore focus via closeModal', () => {
  const closes = code().match(/closeModal\(['"]report-user-modal['"]\)/g) || [];
  assert.ok(closes.length >= 3,
    'overlay, close/cancel buttons and successful submit all route through closeModal');
  assert.doesNotMatch(code(), /classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});
