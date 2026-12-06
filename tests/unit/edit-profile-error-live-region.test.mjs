// A11y regression: the Edit Profile modal's inline #edit-profile-error div is
// the only feedback for a failed async PlexiAPI.updateMyProfile() round-trip
// (server error copy such as validation or permission failures). It used to be
// a plain <div class="error-message"> with no live-region semantics and no
// toast in that branch, so screen readers were never told the save failed.
// It now carries an assertive announcement mechanism. Scalar / attribute
// assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/features/profile.js', import.meta.url);

function source() {
  return readFileSync(SRC, 'utf8');
}
function errorTag() {
  const match = source().match(/<div\b[^>]*\bid="edit-profile-error"[^>]*>/i);
  assert.ok(match, 'features/profile.js must render #edit-profile-error');
  return match[0];
}
function hasAnnouncementMechanism(tag) {
  const role = (tag.match(/\brole\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  const live = (tag.match(/\baria-live\s*=\s*["']([^"']*)["']/i) || [])[1] || '';
  return role === 'status' || role === 'alert' || live === 'polite' || live === 'assertive';
}

test('edit-profile-error announces the async save outcome', () => {
  const tag = errorTag();
  assert.equal(
    hasAnnouncementMechanism(tag), true,
    `#edit-profile-error must expose role=status/alert or aria-live=polite/assertive; got: ${tag}`,
  );
});

test('edit-profile-error is one live region with no duplicate announcer', () => {
  const tag = errorTag();
  assert.equal((tag.match(/\brole\s*=/gi) || []).length, 1, 'exactly one role attribute');
  assert.equal((tag.match(/\baria-live\s*=/gi) || []).length, 1, 'exactly one aria-live attribute');
});

test('the failed-update path writes inline into the announced element', () => {
  assert.match(
    source(),
    /errorEl\.textContent\s*=\s*result\.error\.message/,
    'the async result.error branch must populate the announced inline node',
  );
});
