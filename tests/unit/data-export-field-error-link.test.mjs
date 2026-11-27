// A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the DSAR data-export
// settings sub-form wrote its "Incorrect password" validation failure straight
// into #data-export-error. The text was visible (and mirrored into a polite
// region) but was never associated with the offending #data-export-password
// input: no aria-invalid, no aria-describedby and focus stayed on Submit.
// Wrong-password failures now flow through the shared form-field-error helper.
// Scalar / attribute assertions on raw source bytes only; no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../../src/js/settings/account/data-export.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');

const IMPORT_RE = /import\s*\{\s*flagFieldError,\s*clearFieldError\s*\}\s*from\s*['"]\.\.\/\.\.\/app\/form-field-errors\.js['"]/;

test('data-export reuses the shared field-error helper', () => {
  assert.match(js, IMPORT_RE, 'data-export.js must import the shared field-error helper');
  assert.match(
    js,
    /clearFieldError\(['"]data-export-password['"]\s*,\s*['"]data-export-error['"]\)/,
    'a retry must clear the prior password error state',
  );
});

test('a wrong-password failure flags and focuses the password field', () => {
  assert.match(js, /result\.error\.code === 403/, 'the 403 wrong-password branch must be distinguished');
  assert.match(
    js,
    /flagFieldError\(['"]data-export-password['"]\s*,\s*['"]data-export-error['"]\s*,\s*msg\)/,
    'incorrect password must flag/link/focus #data-export-password via the shared helper',
  );
});

test('the form owns stable field and error ids for the helper', () => {
  assert.match(html, /id=["']data-export-password["']/, 'password control id must exist');
  assert.match(html, /id=["']data-export-error["']/, 'inline error node id must exist');
});
