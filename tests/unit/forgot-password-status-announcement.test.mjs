// WCAG 4.1.3 - status/error messages on the forgot-password form.
//
// forgot-password-page.js writes dynamic text (a "check your email" success
// notice and rate-limit/network errors) into #success-message and
// #error-message. Neither element carried a role or aria-live, so screen-reader
// users were never told the outcome. Assert only the scalar presence of an
// announcement mechanism -- no happy-dom DOM deep-diff.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML_URL = new URL('../../src/forgot-password.html', import.meta.url);

function tagFor(id) {
  const html = readFileSync(HTML_URL, 'utf8');
  const match = html.match(new RegExp(`<div\\b[^>]*\\bid="${id}"[^>]*>`, 'i'));
  assert.ok(match, `forgot-password.html must contain #${id}`);
  return match[0];
}

function hasAnnouncementMechanism(tag) {
  const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  return role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive';
}

for (const id of ['error-message', 'success-message']) {
  const tag = tagFor(id);
  assert.equal(
    hasAnnouncementMechanism(tag),
    true,
    `#${id} must expose role=status/alert or aria-live=polite/assertive; got: ${tag}`,
  );
}
