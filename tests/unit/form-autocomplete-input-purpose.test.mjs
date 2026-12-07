// WCAG 1.3.5 (Identify Input Purpose) regression: inputs that collect the
// current user's credentials / identity data must carry the matching HTML
// autocomplete token. Assertions are scalar strings/booleans read from source
// so the test never deep-diffs a happy-dom DOM object.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const INDEX = read('src/index.html');
const SETTINGS = read('src/settings.html');
const EDIT_JS = read('src/js/settings/profile/edit.js');

/** @returns {Record<string, string|null>} id -> autocomplete token (null if absent) */
function tokens(html) {
  const out = {};
  for (const m of html.matchAll(/<input\b[^>]*>/gi)) {
    const tag = m[0];
    const id = (tag.match(/\bid\s*=\s*"([^"]+)"/i) || [])[1];
    if (!id) continue;
    const ac = (tag.match(/\bautocomplete\s*=\s*"([^"]*)"/i) || [])[1];
    out[id] = ac === undefined ? null : ac;
  }
  return out;
}
const indexTokens = tokens(INDEX);
const settingsTokens = tokens(SETTINGS);

function assertTokens(map, expected) {
  for (const [id, token] of Object.entries(expected)) {
    assert.equal(map[id], token, `#${id} must use autocomplete="${token}"`);
  }
}

test('login form exposes the right autocomplete tokens', () => {
  assertTokens(indexTokens, {
    'server-address': 'url',
    username: 'username',
    password: 'current-password',
    'twofa-code': 'one-time-code',
  });
});

test('settings credential, 2FA and server URL inputs expose the right tokens', () => {
  assertTokens(settingsTokens, {
    '2fa-confirm-code': 'one-time-code',
    'disable-2fa-password': 'current-password',
    'disable-2fa-code': 'one-time-code',
    'delete-password': 'current-password',
    'delete-2fa-code': 'one-time-code',
    'data-export-password': 'current-password',
    'current-password': 'current-password',
    'server-address': 'url',
  });
});

test('the shared edit modal sets a token matching the field being edited', () => {
  assert.match(EDIT_JS, /username:\s*'username'/);
  assert.match(EDIT_JS, /email:\s*'email'/);
  assert.match(EDIT_JS, /password:\s*'new-password'/);
  assert.match(EDIT_JS, /'2fa-password':\s*'current-password'/);
  assert.match(EDIT_JS, /input\.setAttribute\('autocomplete',\s*autocompleteToken\)/);
});

test('no password field disables autocomplete for password managers', () => {
  for (const html of [INDEX, SETTINGS]) {
    for (const m of html.matchAll(/<input\b[^>]*\btype\s*=\s*"password"[^>]*>/gi)) {
      assert.doesNotMatch(m[0], /autocomplete\s*=\s*"off"/i, 'password fields must not use autocomplete="off"');
      assert.match(m[0], /autocomplete\s*=\s*"(current-password|new-password)"/i,
        'password fields must use current-password or new-password');
    }
  }
});
