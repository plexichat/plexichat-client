/**
 * UX-62 feedback completeness (WCAG 4.1.3): a server-icon change that is
 * rejected ({error}) or thrown (transport failure) must surface an announced
 * error that names the reason, success must announce completion, and the
 * change control must never be left disabled/busy. The avatar equivalent was
 * already fixed; the server-icon handler still had a bare await with no catch.
 * Plain scalar/attribute source assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = process.env.UX62_SRC
  || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url);
const src = readFileSync(SRC, 'utf8');

test('a thrown icon upload is captured instead of escaping as a bare rejection', () => {
  assert.match(
    src,
    /catch\s*\(\s*err\s*\)\s*\{/,
    'the icon upload await must be wrapped in a catch that binds the rejection',
  );
  assert.match(
    src,
    /const reason\s*=\s*typeof err\?\.message\s*===\s*'string'\s*\?\s*err\.message\.trim\(\)\s*:\s*''/,
    'the rejection message must be read as the reason with a safe fallback',
  );
});

test('both the thrown and the rejected paths announce the reason', () => {
  assert.match(
    src,
    /showToast\('Failed to upload icon: '\s*\+\s*\(reason\s*\|\|\s*'request failed'\)/,
    'the assertive error toast must name the thrown reason',
  );
  assert.match(
    src,
    /showToast\('Failed to upload icon: '\s*\+\s*\(result\.error\.message\s*\|\|\s*'request failed'\)/,
    'a refused upload must still announce its server reason',
  );
});

test('a successful upload still announces completion', () => {
  assert.match(
    src,
    /showToast\('Server icon updated!',\s*'success'\)/,
    'a completed upload must announce success',
  );
});

test('the change control cannot stay stuck busy/disabled', () => {
  assert.match(
    src,
    /if\s*\(\s*changeIconBtn\s*\)\s*changeIconBtn\.disabled\s*=\s*true/,
    'the in-flight upload must mark the change control busy',
  );
  assert.match(
    src,
    /finally\s*\{[\s\S]*?changeIconBtn\.disabled\s*=\s*false[\s\S]*?iconInput\.value\s*=\s*''/,
    'every outcome (including a throw) must release the control and reset the picker',
  );
});
