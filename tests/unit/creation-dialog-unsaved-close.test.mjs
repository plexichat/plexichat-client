// Regression: the create-server and create-channel dialogs had no unsaved-draft
// veto. The sibling Edit Profile dialog gates closeModal() with `_mayClose`,
// but these two static forms did not, so Escape, the overlay, Cancel/X or a
// programmatic close silently discarded a typed server/channel name. A
// creation draft guard now raises a dirty flag on input/change, vetoes the
// close until the user confirms the discard, and is cleared on a successful
// create. Plain stubs + scalar/boolean assertions only; no happy-dom DOM
// deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  CREATION_DISCARD_MESSAGE,
  mayDiscardCreationDraft,
  createCreationDraftGuard,
} = await import('../../src/js/app/creation-draft.js');

const composerSrc = readFileSync(
  new URL('../../src/js/app/listeners-composer.js', import.meta.url), 'utf8',
);
const modalSrc = readFileSync(
  new URL('../../src/js/ui/modal.js', import.meta.url), 'utf8',
);

test('a dirty close fails closed without an explicit confirmation', () => {
  assert.equal(typeof CREATION_DISCARD_MESSAGE, 'string');
  assert.equal(CREATION_DISCARD_MESSAGE.length > 0, true);
  assert.equal(mayDiscardCreationDraft(false, undefined), true, 'clean closes without a prompt');
  assert.equal(mayDiscardCreationDraft(true, undefined), false, 'no confirmer => never discard silently');
  assert.equal(mayDiscardCreationDraft(true, () => false), false, 'cancelling preserves the draft');
  assert.equal(mayDiscardCreationDraft(true, () => true), true, 'confirming allows the close');
});

test('typing is dirty; cancelling keeps it; confirming clears it', () => {
  let prompts = 0;
  let answer = false;
  const confirm = (message) => {
    prompts += 1;
    assert.equal(message, CREATION_DISCARD_MESSAGE);
    return answer;
  };
  const guard = createCreationDraftGuard();

  assert.equal(guard.isDirty(), false, 'a freshly opened form is clean');
  assert.equal(guard.markDirty(), true, 'typing raises the dirty flag');
  assert.equal(guard.isDirty(), true);

  assert.equal(guard.mayClose(confirm), false, 'a cancelled warning keeps the draft');
  assert.equal(guard.isDirty(), true, 'the draft survives the cancelled close');
  assert.equal(prompts, 1);

  answer = true;
  assert.equal(guard.mayClose(confirm), true, 'confirming lets the dialog close');
  assert.equal(guard.isDirty(), false, 'the dirty state is cleared after the discard');
  assert.equal(prompts, 2);

  assert.equal(guard.mayClose(confirm), true, 'a now-clean close never prompts again');
  assert.equal(prompts, 2, 'no extra confirmation was asked');
});

test('a successful create clears the dirty state without prompting', () => {
  let prompts = 0;
  const guard = createCreationDraftGuard();
  guard.markDirty();
  guard.clear(); // the success path clears before the shared close
  assert.equal(guard.isDirty(), false);
  assert.equal(guard.mayClose(() => { prompts += 1; return false; }), true, 'no unsaved-changes warning after a create');
  assert.equal(prompts, 0);
});

test('closeModal consults the veto before hiding any dialog', async () => {
  // Minimal plain stubs: no happy-dom, no deep DOM assertions.
  const classes = new Set();
  const modal = {
    id: 'create-channel-modal',
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    hasAttribute: () => true,
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
    focus() {},
    parentElement: null,
  };
  globalThis.document = {
    getElementById: (id) => (id === modal.id ? modal : null),
    querySelectorAll: () => [],
    activeElement: null,
    body: { children: [] },
    documentElement: { dataset: {} },
  };
  const prevWindow = globalThis.window;
  globalThis.window = {};
  try {
    const { closeModal } = await import('../../src/js/ui/modal.js');
    modal._mayClose = () => false;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), false, 'a vetoed close keeps the typed draft');

    modal._mayClose = () => true;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), true, 'a clean/confirmed close hides the dialog');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('both creation dialogs are armed and success clears the guard', () => {
  assert.match(composerSrc, /import \{ createCreationDraftGuard \} from '\.\/creation-draft\.js';/);
  assert.match(composerSrc, /armCreationDraftGuard\('create-server-modal', 'create-server-form'\)/);
  assert.match(composerSrc, /armCreationDraftGuard\('create-channel-modal', 'create-channel-form'\)/);
  assert.match(composerSrc, /modal\._mayClose\s*=\s*\(\)\s*=>\s*guard\.mayClose\(/);
  assert.match(composerSrc, /form\.addEventListener\('input', guard\.markDirty\)/);
  assert.match(composerSrc, /form\.addEventListener\('change', guard\.markDirty\)/);
  const clears = composerSrc.match(/_creationDraftGuard\?\.clear\(\)/g) || [];
  assert.equal(clears.length >= 2, true, 'both success paths clear the guard');
  assert.match(composerSrc, /getElementById\("create-server-modal"\)\?\._creationDraftGuard/);
  assert.match(composerSrc, /if \(guard && !guard\.mayClose\(/);
  assert.match(modalSrc, /modal\._mayClose/);
});
