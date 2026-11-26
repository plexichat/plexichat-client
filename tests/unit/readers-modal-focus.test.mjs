/**
 * A11y regression: the "Message Read By" dialog (#readers-modal, built in
 * showReadersList()) used to open by raw classList manipulation — no dialog
 * role, no aria-modal, no focus move into it, and no focus restore on
 * dismissal. Keyboard / screen-reader users were stranded on <body>. It now
 * routes through the shared openModal/closeModal stack, which supplies dialog
 * semantics, initial focus, a Tab trap and opener focus restore.
 * Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/messages/message-ui.js', import.meta.url);

function code() { return readFileSync(SRC, 'utf8'); }

function methodBody() {
  const src = code();
  const start = src.indexOf('showReadersList(message) {');
  assert.notEqual(start, -1, 'showReadersList method must be defined');
  const brace = src.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) return src.slice(brace, i + 1);
    }
  }
  assert.fail('unterminated showReadersList method');
}

test('message-ui imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/ui\/modal\.js['"]/,
    'openModal is imported from ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/ui\/modal\.js['"]/,
    'closeModal is imported from ui/modal.js');
});

test('readers modal opens through openModal so focus enters the dialog', () => {
  const body = methodBody();
  assert.match(body, /openModal\(['"]readers-modal['"]\)/,
    'open routes through openModal (role, aria-modal, labelledby, initial focus)');
  assert.doesNotMatch(body, /classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('readers modal dismissal restores focus via closeModal', () => {
  const body = methodBody();
  const closes = body.match(/closeModal\(['"]readers-modal['"]\)/g) || [];
  assert.ok(closes.length >= 2,
    'both overlay and close button route through closeModal for focus restore');
  assert.doesNotMatch(body, /classList\.add\(['"]hidden['"]\)/,
    'no raw hidden toggle that drops focus to <body>');
});
