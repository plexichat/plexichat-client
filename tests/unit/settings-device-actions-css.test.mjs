/**
 * Visual guard for the settings Known Devices action group.
 * String/scalar assertions only -- no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const JS_URL = new URL('../../src/js/settings/sessions/devices.js', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(css, selector) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in settings.css`);
  return m[1];
}

test('the settings device renderer emits the .device-actions hook', () => {
  const js = readFileSync(JS_URL, 'utf8');
  assert.match(js, /class="device-actions"/);
});

test('device actions are one non-shrinking flex group', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.device-actions');
  assert.match(body, /display:\s*flex\s*;/);
  assert.match(body, /align-items:\s*center\s*;/);
  assert.match(body, /gap:\s*var\(--space-xs\)\s*;/);
  assert.match(body, /flex-shrink:\s*0\s*;/);
});

test('the rule is geometry-only and uses an existing token', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.device-actions');
  assert.doesNotMatch(body, /color\s*:/);
  assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/);
});
