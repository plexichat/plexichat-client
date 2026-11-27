// WCAG 3.3.2 (Labels or Instructions): the registration password field shows a
// visible password-requirements list with id="password-requirements", but the
// input never referenced it via aria-describedby. A screen-reader user focusing
// the field heard only "Password" and none of the five rules. Scalar source
// assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/register.html', import.meta.url), 'utf8');

function inputTag(id) {
  const tags = Array.from(html.matchAll(/<input\b[^>]*>/gi), (m) => m[0]);
  return tags.find((tag) => new RegExp(`\\bid\\s*=\\s*"${id}"`).test(tag)) || '';
}

test('password field links the visible requirements hint via aria-describedby', () => {
  const password = inputTag('password');
  assert.ok(password, 'the password input must exist');
  const ids = (password.match(/\baria-describedby\s*=\s*"([^"]*)"/i) || [])[1] || '';
  assert.ok(ids.split(/\s+/).includes('password-requirements'),
    'aria-describedby must reference the visible #password-requirements hint');
});

test('the referenced hint is the visible password-requirements list', () => {
  assert.match(html, /\bid="password-requirements"/,
    'the requirement hint must exist as a real element with that id');
  for (const req of ['length', 'uppercase', 'lowercase', 'digit', 'special']) {
    assert.match(html, new RegExp(`data-req="${req}"`),
      `#password-requirements must show the ${req} rule`);
  }
});
