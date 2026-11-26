// A11y regression (WCAG 4.1.3 Status Messages): the avatar preview modal's
// inline #avatar-error div is the only feedback for a failed async
// PlexiAPI.uploadAvatar() round-trip (server result.error copy or a thrown
// network error). It used to be a plain <div class="error-message"> with no
// live-region semantics and no toast in either branch, so screen readers were
// never told the upload failed. It now carries an assertive announcement
// mechanism. Scalar / attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/settings/profile/index.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}
function errorTag() {
  const match = source().match(/<div\b[^>]*\bid="avatar-error"[^>]*>/i);
  assert.ok(match, 'settings/profile/index.js must render #avatar-error');
  return match[0];
}
function hasAnnouncementMechanism(tag) {
  const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  return role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive';
}

test('avatar-error announces the async upload outcome', () => {
  const tag = errorTag();
  assert.equal(
    hasAnnouncementMechanism(tag), true,
    `#avatar-error must expose role=status/alert or aria-live=polite/assertive; got: ${tag}`,
  );
});

test('avatar-error is one live region with no duplicate announcer', () => {
  const tag = errorTag();
  assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the failed-upload paths write inline into the announced element', () => {
  assert.match(
    source(),
    /error\.textContent\s*=\s*result\.error\.message/,
    'the async result.error branch must populate the announced inline node',
  );
  assert.match(
    source(),
    /error\.textContent\s*=\s*['"]Failed to upload avatar\. Please try again\.['"]/,
    'the caught async failure must populate the same announced inline node',
  );
});
