// Regression: the join-server dialog (reached from the welcome / add-server
// first-server flow) was the one static creation form with no unsaved-draft
// guard. Its Back button ("back-to-add-server-join") called closeModal()
// unconditionally, and closeModal() resets the dialog's first form, so a
// typed/pasted invite code was silently lost -- unlike the sibling
// create-server Back, which confirms a discard and stays put on cancel.
// Escape / overlay / X lost it too, because no `_mayClose` veto was armed.
// The join form now arms the same creation-draft guard, Back consults it
// before closing, and a successful join clears it before the shared close.
// Scalar/source assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createCreationDraftGuard } = await import(
  '../../src/js/app/creation-draft.js'
);

const composerSrc = readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8',
);
const modalSrc = readFileSync(
  new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8',
);

test('closeModal resets the first form, which is why an unguarded close loses the invite code', () => {
  assert.match(modalSrc, /const form = modal\.querySelector\('form'\);/);
  assert.match(modalSrc, /if \(form\) form\.reset\(\);/);
});

test('a cancelled discard keeps a typed invite code; only confirmation clears it', () => {
  const guard = createCreationDraftGuard();
  assert.equal(guard.isDirty(), false, 'a freshly opened join form is clean');
  guard.markDirty(); // typing/pasting the invite code
  assert.equal(guard.isDirty(), true);
  assert.equal(guard.mayClose(() => false), false, 'cancel on Back keeps the join dialog and its code');
  assert.equal(guard.isDirty(), true, 'the draft survives the cancelled Back');
  assert.equal(guard.mayClose(() => true), true, 'confirming the discard lets Back leave');
  assert.equal(guard.isDirty(), false);
});

test('the join-server form is armed with the creation-draft guard', () => {
  const arms = composerSrc.match(
    /armCreationDraftGuard\('join-server-modal', 'join-server-form'\)/g,
  ) || [];
  assert.equal(arms.length, 1, 'join-server-modal/join-server-form armed exactly once');
});

test('join Back consults the guard before closing, mirroring create-server Back', () => {
  const at = composerSrc.indexOf('getElementById("back-to-add-server-join")');
  assert.notEqual(at, -1, 'join Back handler is present');
  const block = composerSrc.slice(at, at + 700);
  const guardAt = block.indexOf(
    'document.getElementById("join-server-modal")?._creationDraftGuard',
  );
  const mayCloseAt = block.indexOf('if (guard && !guard.mayClose(');
  const closeAt = block.indexOf('window.closeModal("join-server-modal")');
  const openAt = block.indexOf('window.openModal("add-server-modal")');
  assert.notEqual(guardAt, -1, 'join Back reads its draft guard');
  assert.notEqual(mayCloseAt, -1, 'join Back vetoes on a cancelled discard');
  assert.equal(guardAt < mayCloseAt, true, 'guard is read before the veto check');
  assert.equal(mayCloseAt < closeAt, true, 'veto runs before closeModal resets the form');
  assert.equal(closeAt < openAt, true, 'chooser opens only after the join dialog actually closes');
});

test('a successful join clears the guard before the shared close', () => {
  const at = composerSrc.indexOf('await window.joinServer(code)');
  assert.notEqual(at, -1, 'join submit path is present');
  const block = composerSrc.slice(at, at + 500);
  const clearAt = block.indexOf(
    'document.getElementById("join-server-modal")?._creationDraftGuard?.clear()',
  );
  const closeAt = block.indexOf('window.closeModal("join-server-modal")');
  assert.notEqual(clearAt, -1, 'successful join clears the draft guard');
  assert.equal(clearAt < closeAt, true, 'clear runs before closeModal consults _mayClose, so no discard prompt after a join');
});
