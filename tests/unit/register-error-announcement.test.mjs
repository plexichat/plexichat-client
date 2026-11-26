// WCAG 4.1.3 - error status messages on the registration form.
//
// register.js showStatus() writes dynamic validation/network error text into
// #error-message. The element carried no role or aria-live, so screen-reader
// users were never told why registration failed. Assert only the scalar
// presence of an announcement mechanism -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/register.html', import.meta.url);
const JS_URL = new URL('../../src/js/register.js', import.meta.url);

function errorTag() {
  const html = readFileSync(HTML_URL, 'utf8');
  const match = html.match(/<div\b[^>]*\bid="error-message"[^>]*>/i);
  assert.ok(match, 'register.html must contain #error-message');
  return match[0];
}

test('register error message is populated dynamically', () => {
  const js = readFileSync(JS_URL, 'utf8');
  assert.equal(
    /getElementById\(\s*['"]error-message['"]\s*\)/.test(js)
      && /\.textContent\s*=/.test(js),
    true,
    'register.js must write dynamic text into #error-message',
  );
});

test('register error message exposes a live announcement mechanism', () => {
  const tag = errorTag();
  const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  assert.equal(
    role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive',
    true,
    `#error-message must expose role=status/alert or aria-live=polite/assertive; got: ${tag}`,
  );
});
