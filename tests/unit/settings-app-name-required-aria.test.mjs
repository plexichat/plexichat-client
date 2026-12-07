// WCAG 3.3.2 / 4.1.2 regression: the Settings -> Applications "Application
// Name" field is mandatory (native `required` plus a visible hint linked via
// aria-describedby) but did not expose that requiredness to assistive
// technology with aria-required="true". Scalar source/attribute assertions
// only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SETTINGS = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

function appNameInput(src) {
  const m = src.match(/<input\b[^>]*\bid\s*=\s*"app-name"[^>]*>/i);
  return m ? m[0] : '';
}

test('Application Name field keeps its native required attribute', () => {
  const input = appNameInput(SETTINGS);
  assert.ok(input, 'expected #app-name input in settings.html');
  assert.match(input, /\brequired(?=\s|>)/i, 'field must remain natively required');
});

test('Application Name field exposes requiredness to assistive tech', () => {
  const input = appNameInput(SETTINGS);
  assert.match(input, /\baria-required\s*=\s*"true"/i,
    'a natively required field must also carry aria-required="true"');
  assert.match(input, /\baria-describedby\s*=\s*"app-name-hint"/i,
    'the existing hint association must be preserved');
});
