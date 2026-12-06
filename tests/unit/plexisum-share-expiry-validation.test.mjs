// Usability regression: the PlexiSum "Link expiry in days" control is a free
// numeric input (min="1", no max) in the permission/link-sharing dialog, but
// its Create-link handler used `Math.max(1, Number(expiry.value) || 7)`:
// fractional days (e.g. 1.5), absurdly long retention (e.g. 9999 / 1e6),
// negatives, non-numeric and zero values were silently clamped/coerced and
// baked into the share URL with no inline feedback. The sibling PlexiStash
// share panel caps link expiry at 2,592,000 seconds (30 days), so this asserts
// the pure 1-30 whole-day contract with scalar checks only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  validateShareExpiryDays,
  SHARE_EXPIRY_DEFAULT_DAYS,
} = await import(
  '../../src/js/suite/apps/plexisum/workspace/validate-share-expiry.js'
);

test('invalid link expiry is rejected and carries an inline error message', () => {
  // 0 / -5 / 1.5 / 31 / 9999 / 1e6 / 'abc' / '12abc' / '1e2' / NaN were all
  // silently coerced or passed through by the old raw-value path.
  for (const raw of ['0', '-5', '-30', '1.5', '2.5', '31', '9999', '1000000', 'abc', '12abc', '1e2', NaN]) {
    const result = validateShareExpiryDays(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(result.value, null, `expected no value for ${JSON.stringify(raw)}`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank input uses the 7-day default and in-range whole days parse to integers', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const result = validateShareExpiryDays(raw);
    assert.equal(result.ok, true, `expected blank ${JSON.stringify(raw)} to use the default`);
    assert.equal(result.value, SHARE_EXPIRY_DEFAULT_DAYS);
    assert.equal(result.error, '');
  }
  assert.equal(validateShareExpiryDays('1').value, 1);
  assert.equal(validateShareExpiryDays('7').value, 7);
  assert.equal(validateShareExpiryDays('30').value, 30);
  assert.equal(validateShareExpiryDays(' 14 ').value, 14);
  assert.equal(validateShareExpiryDays('30').ok, true);
  assert.equal(validateShareExpiryDays('7').error, '');
});
