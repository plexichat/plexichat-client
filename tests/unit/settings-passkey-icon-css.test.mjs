/**
 * Visual guard for the Security > Passkeys row icon.
 * Scalar CSS/markup/attribute assertions only -- no happy-dom DOM or deep diff.
 *
 * Both passkey renderers emit `<div class="passkey-icon">` at the head of the
 * `.passkey-info` flex row, but no committed rule styled that class: the lock
 * glyph had no shrink protection, no centring and no themed ink, so a long
 * device name could crumple it and its default body colour gave no affordance.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const RENDERERS = [
  '../../src/js/settings/security/passkeys.js',
  '../../src/js/modules/settings/settings-sessions.js',
];

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(css, selector) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in settings.css`);
  return m[1];
}

test('both passkey renderers emit the .passkey-icon attribute hook', () => {
  for (const rel of RENDERERS) {
    const js = readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(js, /class="passkey-icon"/, `${rel} must emit class="passkey-icon"`);
  }
});

test('the passkey icon is a centred, non-shrinking flex cell', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.passkey-icon');
  assert.match(body, /display:\s*flex\s*;/);
  assert.match(body, /align-items:\s*center\s*;/);
  assert.match(body, /justify-content:\s*center\s*;/);
  assert.match(body, /flex-shrink:\s*0\s*;/);
});

test('the icon uses existing theme tokens and no hard-coded colour', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.passkey-icon');
  assert.match(body, /font-size:\s*var\(--text-lg\)\s*;/);
  assert.match(body, /color:\s*var\(--accent-ink\)\s*;/);
  assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(body, /\brgba?\(/);
});
