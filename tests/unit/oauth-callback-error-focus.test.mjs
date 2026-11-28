// WCAG: a failed / denied / expired OAuth flow must surface an announced,
// actionable error with focus moved to it, instead of a blank page or a
// silent redirect. Plain-stub, scalar/attribute assertions only (no DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = new URL('../../src/oauth-callback.html', import.meta.url);
const JS = new URL('../../src/js/entry-oauth-callback.js', import.meta.url);

function statusTag() {
  const html = readFileSync(HTML, 'utf8');
  const m = html.match(/<[a-z]+\b[^>]*\bid=["']oauth-status["'][^>]*>/i);
  assert.ok(m, '#oauth-status must exist in oauth-callback.html');
  return m[0];
}

test('OAuth callback status is programmatically focusable', () => {
  assert.match(
    statusTag(),
    /\btabindex\s*=\s*["']-1["']/i,
    '#oauth-status needs tabindex="-1" so a failure can move focus onto it',
  );
});

test('OAuth error helper announces assertively and moves focus', () => {
  const js = readFileSync(JS, 'utf8');
  const helper = (js.match(/function showOAuthError[\s\S]*?\n\}/) || [])[0] || '';
  assert.ok(helper, 'showOAuthError helper must exist');
  assert.match(helper, /statusEl\.focus\(\)/, 'error helper must move focus onto the error');
  assert.match(
    helper,
    /setAttribute\(\s*["']role["']\s*,\s*["']alert["']\s*\)/,
    'error helper must announce assertively via role=alert',
  );
});

test('all OAuth failure paths route through the focused error helper', () => {
  const js = readFileSync(JS, 'utf8');
  const calls = js.match(/showOAuthError\(statusEl,\s*['"]/g) || [];
  assert.ok(calls.length >= 5, `expected >=5 focused-error calls, got ${calls.length}`);
  assert.equal(
    /statusEl\.textContent\s*=\s*["'](?:Sign-in failed|OAuth error)/.test(js),
    false,
    'failure text must not be written with a bare textContent assignment',
  );
});
