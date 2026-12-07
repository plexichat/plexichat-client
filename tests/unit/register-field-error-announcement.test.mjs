// WCAG 4.1.3 regression: registration inline field errors are associated with
// their control via aria-describedby / aria-invalid, but the dynamically
// created <small class="field-error"> carried no role=alert / aria-live, so
// screen readers were not told that validation had failed. Scalar source and
// attribute assertions only -- no happy-dom DOM instantiation or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/register.js', import.meta.url), 'utf8');

function showFieldErrorBody() {
  const start = SRC.indexOf('function showFieldError(');
  assert.notEqual(start, -1, 'register.js must define showFieldError');
  const end = SRC.indexOf('async function handleRegisterSubmit(', start);
  assert.notEqual(end, -1, 'showFieldError must be followed by handleRegisterSubmit');
  return SRC.slice(start, end);
}

const BODY = showFieldErrorBody();

test('registration inline field errors announce as an assertive alert', () => {
  assert.match(
    BODY,
    /setAttribute\(\s*["']role["']\s*,\s*["']alert["']\s*\)/,
    'the inline error must carry role=alert so its text is announced',
  );
  assert.match(
    BODY,
    /setAttribute\(\s*["']aria-live["']\s*,\s*["']assertive["']\s*\)/,
    'the inline error must carry aria-live=assertive',
  );
});

test('field-error association contract is preserved', () => {
  assert.match(BODY, /setAttribute\(\s*["']aria-invalid["']\s*,\s*["']true["']\s*\)/,
    'the offending control must still be flagged aria-invalid');
  assert.match(BODY, /setAttribute\(\s*["']aria-describedby["']/,
    'the offending control must still reference the inline error');
  assert.match(BODY, /error\.textContent\s*=\s*message/,
    'the visible message copy must still be written');
  assert.match(BODY, /input\.focus\(\)/,
    'focus must still move to the offending field');
});

test('announcement attributes are set before the message text is written', () => {
  const created = BODY.indexOf('document.createElement("small")');
  const firstWrite = BODY.indexOf('error.textContent = message;');
  assert.ok(created !== -1 && firstWrite !== -1 && created < firstWrite,
    'expected the inline error to be created before its text is written');
  const beforeWrite = BODY.slice(0, firstWrite);
  assert.equal(
    /setAttribute\(\s*["']role["']\s*,\s*["']alert["']\s*\)/.test(beforeWrite) &&
      /setAttribute\(\s*["']aria-live["']\s*,\s*["']assertive["']\s*\)/.test(beforeWrite),
    true,
    'role and aria-live must be set before the message text is written',
  );
});
