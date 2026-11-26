/**
 * A11y regression: the Pinned Messages dialog (#pinned-messages-modal, built in
 * showPinnedMessagesModal in message-actions.js) was opened with a raw .hidden
 * class toggle: no dialog role/name, no focus move into it and no focus restore
 * on dismissal. It now routes through the shared openModal/closeModal stack,
 * which supplies dialog semantics, initial focus, a Tab trap and opener focus
 * restore. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/modules/messages/message-actions.js', import.meta.url);
function code() { return readFileSync(SRC, 'utf8'); }

function pinnedModalSource() {
  const src = code();
  const start = src.indexOf('showPinnedMessagesModal(messages) {');
  const end = src.indexOf('/** Show report message modal */', start);
  assert.ok(start !== -1 && end > start, 'pinned messages dialog region located');
  return src.slice(start, end);
}

test('message-actions.js imports the shared modal helpers', () => {
  const src = code();
  assert.match(src, /import\s*\{[^}]*\bopenModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/ui\/modal\.js['"]/,
    'openModal imported from ../../ui/modal.js');
  assert.match(src, /import\s*\{[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/\.\.\/ui\/modal\.js['"]/,
    'closeModal imported from ../../ui/modal.js');
});

test('Pinned Messages modal opens through openModal so focus enters the dialog', () => {
  const src = pinnedModalSource();
  assert.match(src, /openModal\(['"]pinned-messages-modal['"]\)/,
    'open routes through openModal (focus move + dialog role/name)');
  assert.doesNotMatch(src, /classList\.remove\(['"]hidden['"]\)/,
    'no raw hidden toggle that skips focus management');
});

test('Pinned Messages modal dismissals restore focus via closeModal', () => {
  const src = pinnedModalSource();
  const closes = src.match(/closeModal\(['"]pinned-messages-modal['"]\)/g) || [];
  assert.ok(closes.length >= 3,
    'overlay, close button and jump-to-message paths all route through closeModal');
  assert.doesNotMatch(src, /classList\.add\(['"]hidden['"]\)/,
    'no raw visibility toggles remain in the pinned dialog');
});
