/**
 * Visual regression for the Invite modal's copy-control row. Scalar CSS and
 * markup assertions only -- no happy-dom DOM construction or deep-diff.
 *
 * `.copy-input-group` wraps the readonly invite link field and its Copy
 * button in app.html, but the class had no stylesheet rule. Since every
 * `.form-group input` is width:100%, the button wrapped onto a second line.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/components/inputs.css', import.meta.url);
const HTML_URL = new URL('../../src/app.html', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in inputs.css`);
  return m[1];
}

function groupMarkup() {
  const html = readFileSync(HTML_URL, 'utf8');
  const m = /<div\b[^>]*\bclass="copy-input-group"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  assert.ok(m, 'expected a .copy-input-group wrapper in src/app.html');
  return m[1];
}

test('invite link field and Copy button share one aligned flex row', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.copy-input-group');
  assert.match(body, /display:\s*flex\s*;/, 'the group must lay out its children as a row');
  assert.match(body, /align-items:\s*stretch\s*;/, 'the field and button must share the row height');
  assert.match(body, /gap:\s*var\(--space-sm\)\s*;/, 'use the existing spacing token, not a magic gap');
});

test('the readonly field shrinks while the feedback button keeps its size', () => {
  const css = readFileSync(CSS_URL, 'utf8');
  const field = ruleBody(css, '.copy-input-group .form-input');
  assert.match(field, /flex:\s*1\b/, 'the link field must absorb the remaining row width');
  assert.match(field, /min-width:\s*0\s*;/, 'the field must be allowed to shrink');
  assert.match(ruleBody(css, '.copy-input-group .btn'), /flex-shrink:\s*0\s*;/,
      'the "Copy" -> "Copied!" label change must not squeeze the button');
});

test('the styled group still wraps the live invite link and button', () => {
  const group = groupMarkup();
  assert.match(group, /id="invite-link"/, 'the readonly field must remain in the group');
  assert.match(group, /\breadonly\b/, 'the invite link must remain read-only');
  assert.match(group, /id="copy-invite-btn"/, 'the Copy button must remain in the group');
  assert.match(group, /aria-label="Copy invite link"/, 'the named copy control must remain');
});
