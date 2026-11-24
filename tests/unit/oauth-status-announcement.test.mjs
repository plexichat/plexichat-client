// WCAG 4.1.3 - status messages on the OAuth callback page.
//
// entry-oauth-callback.js writes dynamic text (progress, "enter your 2FA
// code", and sign-in errors) into #oauth-status. The element carried no role
// or aria-live, so screen-reader users were never told the outcome. Assert
// only the scalar presence of an announcement mechanism -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/oauth-callback.html', import.meta.url);
const JS_URL = new URL('../../src/js/entry-oauth-callback.js', import.meta.url);

function statusTag() {
  const html = readFileSync(HTML_URL, 'utf8');
  const match = html.match(/<[a-z]+\b[^>]*\bid="oauth-status"[^>]*>/i);
  assert.ok(match, 'oauth-callback.html must contain #oauth-status');
  return match[0];
}

test('OAuth callback status is populated dynamically', () => {
  const js = readFileSync(JS_URL, 'utf8');
  assert.equal(
    /getElementById\(\s*['"]oauth-status['"]\s*\)/.test(js)
      && /statusEl\.textContent\s*=/.test(js),
    true,
    'entry-oauth-callback.js must write dynamic text into #oauth-status',
  );
});

test('OAuth callback status exposes a live announcement mechanism', () => {
  const tag = statusTag();
  const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  assert.equal(
    role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive',
    true,
    `#oauth-status must expose role=status/alert or aria-live=polite/assertive; got: ${tag}`,
  );
});
