/**
 * Visual guard for the settings Profile > Custom Status "Emoji" row.
 * Scalar CSS/markup assertions only -- no happy-dom construction or deep diff.
 *
 * `.input-with-button` wraps the readonly single-glyph field and its "Pick"
 * button in settings.html, but the class had no stylesheet rule. Because every
 * `.form-group input` is width:100%, the button wrapped onto a second line and
 * the emoji preview stretched across the whole settings card.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/components/inputs.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in inputs.css`);
  return m[1];
}

test('emoji field and Pick button share one aligned flex row', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.input-with-button');
  assert.match(body, /display:\s*flex\s*;/, 'the group must lay out its children as a row');
  assert.match(body, /align-items:\s*stretch\s*;/, 'the field and button must share the row height');
  assert.match(body, /gap:\s*var\(--space-sm\)\s*;/, 'use the existing spacing token, not a magic gap');
});

test('readonly emoji field shrinks while the Pick button keeps its size', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  const field = ruleBody(css, '.input-with-button input');
  assert.match(field, /flex:\s*1\b/, 'the emoji field must absorb the remaining row width');
  assert.match(field, /min-width:\s*0\s*;/, 'the field must be allowed to shrink');
  assert.match(ruleBody(css, '.input-with-button .btn'), /flex-shrink:\s*0\s*;/,
      'the Pick button must not be squeezed by a long field');
});

test('the styled group still wraps the live emoji field and Pick button', () => {
  const html = readFileSync(HTML_URL, 'utf8');
  const m = /<div\b[^>]*\bclass="input-with-button"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  assert.ok(m, 'expected a .input-with-button wrapper in src/settings.html');
  assert.match(m[1], /id="custom-emoji"/, 'the emoji field must remain in the group');
  assert.match(m[1], /\breadonly\b/, 'the emoji field must remain read-only');
  assert.match(m[1], /id="status-emoji-btn"/, 'the Pick button must remain in the group');
});
