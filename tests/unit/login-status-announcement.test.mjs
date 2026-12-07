// WCAG 4.1.3 - status messages on the login form.
//
// login.js showStatus() writes dynamic text (info and error) into the single
// #status-message element on index.html, toggling its `hidden` class. That
// element had no role=status/alert and no aria-live, so screen-reader users
// were never told about login/2FA/OAuth outcomes even though they were shown
// visually. Assert only the scalar presence of an announcement mechanism -- no
// happy-dom DOM deep-diff (see scripts/run-node-test.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/index.html', import.meta.url);

function statusTag() {
  const html = readFileSync(HTML_URL, 'utf8');
  const match = html.match(/<div\b[^>]*\bid="status-message"[^>]*>/i);
  assert.ok(match, 'index.html must contain the #status-message element');
  return match[0];
}

const tag = statusTag();
const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';

const hasAnnouncementMechanism =
  role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive';

assert.equal(
  hasAnnouncementMechanism,
  true,
  `#status-message must expose role=status/alert or aria-live=polite/assertive; got role="${role}" aria-live="${live}"`,
);
