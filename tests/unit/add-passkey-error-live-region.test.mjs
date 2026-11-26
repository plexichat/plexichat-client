/**
 * A11y regression: the Add Passkey modal's inline #add-passkey-error node is
 * the only feedback for the async WebAuthn registration round-trip
 * (navigator.credentials.create + PlexiAPI.registerPasskey). handleAddPasskey()
 * wrote the failure copy into that node purely visually (textContent) with no
 * role=alert and no aria-live, so screen-reader users were never told the
 * async registration had failed. The node now carries assertive alert
 * semantics. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = new URL('../../src/settings.html', import.meta.url);
const SRC = new URL('../../src/js/settings/security/passkeys.js', import.meta.url);

function html() { return readFileSync(HTML, 'utf8'); }
function src() { return readFileSync(SRC, 'utf8'); }

function errorTag() {
  const match = html().match(/<div[^>]*id="add-passkey-error"[^>]*>/);
  assert.ok(match, 'settings.html must define the #add-passkey-error node');
  return match[0];
}

test('add-passkey-error is an assertive alert region', () => {
  const tag = errorTag();
  assert.match(tag, /role="alert"/, 'inline error is an alert region');
  assert.match(tag, /aria-live="assertive"/, 'inline error is announced assertively');
});

test('async registration failures still write into the announced node', () => {
  const code = src();
  assert.match(
    code,
    /const errorDiv = document\.getElementById\('add-passkey-error'\)/,
    'the async handler resolves the announced inline node',
  );
  assert.match(
    code,
    /errorDiv\.textContent = err\.message \|\| 'Failed to add passkey'/,
    'the async registration catch writes the failure into that node',
  );
});

test('exactly one live region and no nested announcer on the error node', () => {
  const tag = errorTag();
  assert.equal((tag.match(/aria-live/g) || []).length, 1, 'exactly one aria-live attribute');
  assert.equal((tag.match(/role=/g) || []).length, 1, 'exactly one role attribute');
});
