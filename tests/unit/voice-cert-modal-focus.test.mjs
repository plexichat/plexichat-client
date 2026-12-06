// A11Y regression: the voice "Setup Required" certificate dialog was built and
// torn down by hand (modal.remove()) without ever entering the shared modal
// stack. That skipped the focus move on open, the Tab trap, and focus restore
// on close -- removing the focused control dropped keyboard focus to <body>.
// Scalar source assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/voice/media.js', import.meta.url), 'utf8');
const start = SRC.indexOf('    _showCertificateInstructions(serverUrl) {');
assert.ok(start !== -1, 'showCertificateInstructions present');
const end = SRC.indexOf('\n_cleanup() {', start);
const FN = end === -1 ? SRC.slice(start) : SRC.slice(start, end);

test('voice certificate dialog uses the shared modal helpers', () => {
  assert.match(
    SRC,
    /import\s*\{[^}]*\bopenModal\b[^}]*\bcloseModal\b[^}]*\}\s*from\s*['"]\.\.\/ui\/modal\.js['"]/,
    'openModal and closeModal are imported from the shared modal module',
  );
  assert.match(FN, /openModal\('voice-cert-modal'\)/, 'openModal moves focus into the dialog and traps Tab');
  assert.match(FN, /const close = \(\) => closeModal\('voice-cert-modal'\)/, 'shared close helper restores focus');
});

test('voice certificate dialog does not remove its own focused control', () => {
  assert.ok(!FN.includes('modal.remove()'), 'no direct remove that strands focus on <body>');
  const closeAt = FN.indexOf('const close = () => closeModal');
  const overlayAt = FN.indexOf("modal.querySelector('.modal-overlay').addEventListener('click', close)", closeAt);
  const dataCloseAt = FN.indexOf("modal.querySelectorAll('[data-close]').forEach", closeAt);
  assert.ok(closeAt !== -1 && overlayAt !== -1 && dataCloseAt !== -1,
    'both dismiss paths are wired to the restoring close helper');
});

test('voice certificate dialog reopens a reused hidden dialog on retry', () => {
  assert.ok(!/getElementById\('voice-cert-modal'\)\)\s*return;/.test(FN), 'no stale early return on the hidden dialog');
  assert.match(FN, /let modal = document\.getElementById\('voice-cert-modal'\)/, 'existing dialog is reused');
  assert.match(FN, /document\.body\.appendChild\(modal\)/, 'dialog stays attached to the body');
  assert.match(FN, /modal\.innerHTML = `/, 'body is refreshed so close controls get fresh listeners');
});
