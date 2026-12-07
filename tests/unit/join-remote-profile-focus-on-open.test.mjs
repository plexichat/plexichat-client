// A11Y regression: the federated Join remote-member row opens a hand-built
// "remote user profile" modal that is appended to document.body, far from the
// row in DOM order. Focus used to stay on the row, so keyboard users could not
// reach the profile's Close / Send Message controls or dismiss the modal
// without a long Tab tour back through the member list. The modal now moves
// focus to its Close control on open. Scalar source assertions only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/join.js', import.meta.url),
  'utf8',
);

test('remote profile modal is click-opened and body-appended', () => {
  assert.ok(SRC.includes('showRemoteUserProfile(user) {'), 'profile modal entry point present');
  assert.ok(
    SRC.includes("el.addEventListener('click', () => this.showRemoteUserProfile(user));"),
    'a click on the federated member row opens the profile',
  );
  assert.ok(SRC.includes('document.body.appendChild(modal);'), 'profile modal appended to body');
});

test('click-opened remote profile modal moves focus into the modal on open', () => {
  const mountAt = SRC.indexOf('document.body.appendChild(modal);');
  assert.ok(mountAt !== -1, 'modal mount site present');
  const mountBlock = SRC.slice(mountAt, mountAt + 900);
  assert.ok(
    /modal\.querySelector\('\.modal-close'\)\?\.focus\?\.\(\);/.test(mountBlock),
    'focus lands on the Close control when the modal opens',
  );
});
