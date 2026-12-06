// A11Y regression: the federated Join remote-member row opens a hand-built
// "remote user profile" modal that takes focus into its Close control on open.
// Both close paths used to call modal.remove() directly, which removed the
// focused control and dropped focus to <body> instead of returning it to the
// member row that opened the profile. Scalar source assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/join.js', import.meta.url), 'utf8');
const start = SRC.indexOf('    showRemoteUserProfile(user) {');
assert.ok(start !== -1, 'showRemoteUserProfile present');
const nextDoc = SRC.indexOf('\n    /**', start + 10);
const FN = nextDoc === -1 ? SRC.slice(start) : SRC.slice(start, nextDoc);

test('remote profile captures the opener before moving focus into the modal', () => {
  assert.match(FN, /const profileOpener =/, 'the opener is captured');
  assert.match(FN, /document\.activeElement/, 'the opener comes from the live active element');
  const captureAt = FN.indexOf('const profileOpener');
  const focusAt = FN.indexOf("modal.querySelector('.modal-close')?.focus?.();");
  assert.ok(captureAt !== -1 && focusAt !== -1, 'capture and open-focus sites present');
  assert.ok(captureAt < focusAt, 'opener captured before focus moves into the modal');
});

test('both remote profile close paths restore focus to the opener', () => {
  assert.match(FN, /const closeProfile = \(\) => \{/, 'a shared restoring close helper exists');
  const helperAt = FN.indexOf('const closeProfile');
  const removeAt = FN.indexOf('modal.remove();', helperAt);
  const restoreAt = FN.indexOf('profileOpener.focus();', helperAt);
  assert.ok(removeAt !== -1 && restoreAt !== -1, 'helper removes the modal and restores focus');
  assert.ok(restoreAt > removeAt, 'focus is restored after the modal is removed');
  assert.match(FN, /document\.contains\(profileOpener\)/, 'restore guarded by a still-live opener');
  assert.ok(
    FN.includes("modal.querySelector('.modal-backdrop').addEventListener('click', closeProfile);"),
    'backdrop click goes through the restoring close helper',
  );
  assert.ok(
    FN.includes("modal.querySelector('.modal-close').addEventListener('click', closeProfile);"),
    'Close button goes through the restoring close helper',
  );
});
