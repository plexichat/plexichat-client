// A11y regression (WCAG 4.1.3 Status Messages): the Settings -> Applications
// list writes a failed async getMyApplications() round-trip into a plain inline
// <div class="error"> with no role and no aria-live, so screen readers were
// never told the load failed. Both error branches now carry role=alert and
// aria-live=assertive. Scalar / attribute assertions on raw source bytes;
// no happy-dom DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appsJs = readFileSync(
  process.env.PLEXICHAT_APPLICATIONS_JS
    || new URL('../../src/js/settings/applications/index.js', import.meta.url),
  'utf8',
);

test('the applications list error is feedback for an async fetch', () => {
  assert.match(appsJs, /await PlexiAPI\.getMyApplications\(\)/,
    'the error follows an async round-trip');
});

test('both async load-error branches are assertive live regions', () => {
  const tags = appsJs.match(/<div class="error"[^>]*>Failed to load applications/g) || [];
  assert.equal(tags.length, 2,
    'the result.error branch and the caught-throw branch both write inline feedback');
  for (const tag of tags) {
    assert.match(tag, /role="alert"/, 'inline error must be an alert region');
    assert.match(tag, /aria-live="assertive"/, 'inline error must be asserted');
    assert.doesNotMatch(tag, /aria-live="off"/, 'live region must not be silenced');
  }
});

test('no unannounced plain inline load error remains', () => {
  assert.doesNotMatch(appsJs, /<div class="error">Failed to load applications/,
    'every load failure must carry live-region semantics');
});
