/**
 * UX-55 feedback completeness (WCAG 4.1.3): PlexiAPI.request throws on a
 * transport failure (it only resolves to {error} for HTTP responses), so a
 * dropped avatar upload lands in the upload button's catch. That branch used
 * to discard the rejection and write only a generic
 * "Failed to upload avatar. Please try again." into the assertive #avatar-error
 * live region -- the user was told the upload failed but never why, unlike
 * the profile-save and status flows which name the underlying reason.
 *
 * The catch now binds the error and appends its reason to the same announced
 * node, while keeping the accepted fallback copy and the finally-based busy
 * release intact. Plain scalar/attribute source assertions only; no happy-dom
 * DOM construction or deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = process.env.UX55_SRC
  || new URL('../../src/js/settings/profile/index.js', import.meta.url);
const src = readFileSync(SRC, 'utf8');

test('a thrown avatar upload is captured instead of being silently discarded', () => {
  assert.match(
    src,
    /catch\s*\(\s*err\s*\)\s*\{/,
    'the avatar upload catch must bind the rejection so it can be reported',
  );
});

test('the announced inline avatar error includes the thrown failure reason', () => {
  assert.match(
    src,
    /const reason\s*=\s*typeof err\?\.message\s*===\s*'string'\s*\?\s*err\.message\.trim\(\)\s*:\s*''/,
    'the rejection message must be read as the reason (with a safe fallback)',
  );
  assert.match(
    src,
    /if\s*\(\s*reason\s*\)\s*error\.textContent\s*\+=\s*`\s*Reason:\s*\$\{reason\}`/,
    'the assertive #avatar-error live region must append the reason',
  );
});

test('the announced fallback copy and busy release remain intact', () => {
  assert.match(
    src,
    /error\.textContent\s*=\s*'Failed to upload avatar\. Please try again\.'/,
    'the accepted generic announcement must still be written first',
  );
  assert.match(
    src,
    /finally\s*\{[\s\S]*?uploadBtn\.disabled\s*=\s*false[\s\S]*?uploadBtn\.textContent\s*=\s*'Upload Avatar'/,
    'a rejected upload must not leave the action stuck busy/disabled',
  );
});

test('a successful upload still announces completion', () => {
  assert.match(
    src,
    /showToast\('Avatar updated!',\s*'success'\)/,
    'a completed upload must announce success',
  );
});
