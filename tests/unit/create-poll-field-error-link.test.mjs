// A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the Create Poll form announced
// its inline #create-poll-error via role=alert but never associated that message
// with the control that failed - no aria-invalid, no aria-describedby and focus
// stayed on the submit button. Validation failures now flow through the shared
// form-field-error helper, which flags + describes + focuses the offending
// control and clears the state on correction. Scalar / attribute assertions on
// raw source bytes only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const initJs = readFileSync(new URL('../../src/js/app/init.js', import.meta.url), 'utf8');

const IMPORT_RE = /import\s*\{\s*flagFieldError,\s*clearFieldError\s*\}\s*from\s*['"]\.\/form-field-errors\.js['"]/;

test('create-poll handler reuses the shared field-error helper', () => {
  assert.match(initJs, IMPORT_RE, 'init.js must import the shared field-error helper');
  assert.match(initJs, /clearFieldError\(["']poll-question["']\s*,\s*POLL_ERROR_ID\)/,
    'prior question error state must be cleared on each submit');
  assert.match(initJs, /clearFieldError\(["']poll-duration["']\s*,\s*POLL_ERROR_ID\)/,
    'prior duration error state must be cleared on each submit');
  assert.match(initJs, /clearPollFieldErrors\(\);/,
    'submit must clear prior poll field state');
});

test('question failure flags and focuses the question field', () => {
  assert.match(
    initJs,
    /flagFieldError\(["']poll-question["']\s*,\s*POLL_ERROR_ID\s*,\s*["']Question is required["']\)/,
    'a missing question must flag/focus #poll-question via the shared helper'
  );
});

test('option-count failure flags and focuses an option control', () => {
  assert.match(initJs, /flagPollOptionsError\(["']Add at least 2 options["']\)/,
    'an option-count failure must flag a poll option control');
  assert.match(
    initJs,
    /const flagPollOptionsError[\s\S]*?flagFieldError\(first\.id,\s*POLL_ERROR_ID,\s*message\)/,
    'the option helper must flag the first option control via the shared helper'
  );
});

test('duration failure flags and focuses the duration field', () => {
  assert.match(
    initJs,
    /flagFieldError\(["']poll-duration["']\s*,\s*POLL_ERROR_ID\s*,\s*["']Duration must be between 1 and 168 hours["']\)/,
    'an invalid duration must flag/focus #poll-duration via the shared helper'
  );
});
