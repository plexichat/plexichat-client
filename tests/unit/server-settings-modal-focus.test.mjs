/**
 * A11y regression: the server settings dialog (#server-settings-modal, built
 * in openServerSettings) was opened with a raw .hidden class toggle: no dialog
 * role/name, no focus move into it and no focus restore on dismissal. It now
 * routes through the shared openModal/closeModal stack, which supplies dialog
 * semantics, initial focus, a Tab trap and opener focus restore. Scalar /
 * attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url);
function code() { return readFileSync(SRC, 'utf8'); }

test('server-settings-ui.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/ui\/modal\.js['"]/,
    'openModal imported from ../../../ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/\.\.\/ui\/modal\.js['"]/,
    'closeModal imported from ../../../ui/modal.js');
});

test('server settings modal opens through openModal so focus enters the dialog', () => {
  const src = code();
  assert.match(src, /openModal\(['"]server-settings-modal['"]\)/,
    'open routes through openModal (focus move + dialog semantics)');
  assert.doesNotMatch(src, /modal\.classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('server settings modal dismissals restore focus via closeModal', () => {
  const src = code();
  const closes = src.match(/closeModal\(['"]server-settings-modal['"]\)/g) || [];
  assert.ok(closes.length >= 4,
    'overlay, close button, Escape and delete paths all route through closeModal');
  assert.doesNotMatch(src, /modal\.classList\.(add|remove)\(['"]hidden['"]\)/,
    'no raw modal visibility toggles remain anywhere in the module');
});
