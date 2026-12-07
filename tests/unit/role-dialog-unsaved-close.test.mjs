// Regression: the Create/Edit Role dialog (#role-modal) accepted a typed role
// name, colour and permission toggles but installed no _mayClose veto. Escape,
// the overlay, X and Cancel all route through closeModal(), which consults a
// modal's _mayClose; the role modal never set one, so typed input was silently
// discarded. Add a pure guard wired to form input/change, clear it on a
// successful save (and on reopen). Plain stubs + scalar assertions only; no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  ROLE_DISCARD_MESSAGE,
  mayDiscardRoleDraft,
  createRoleDraftGuard,
} = await import('../../src/js/modules/servers/parts/role-draft.js');

const rolesSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-roles.js', import.meta.url), 'utf8',
);

test('a dirty role draft fails closed without an explicit confirmation', () => {
  assert.equal(typeof ROLE_DISCARD_MESSAGE, 'string');
  assert.equal(ROLE_DISCARD_MESSAGE.length > 0, true);
  assert.equal(mayDiscardRoleDraft(false, undefined), true, 'clean closes without a prompt');
  assert.equal(mayDiscardRoleDraft(true, undefined), false, 'no confirmer => never discard silently');
  assert.equal(mayDiscardRoleDraft(true, () => false), false, 'cancelling preserves the draft');
  assert.equal(mayDiscardRoleDraft(true, () => true), true, 'confirming allows the close');
});

test('typing is dirty; cancelling keeps it; confirming clears it', () => {
  let prompts = 0;
  let answer = false;
  const confirm = (message) => {
    prompts += 1;
    assert.equal(message, ROLE_DISCARD_MESSAGE);
    return answer;
  };
  const guard = createRoleDraftGuard();

  assert.equal(guard.isDirty(), false, 'a freshly opened role form is clean');
  assert.equal(guard.markDirty(), true, 'typing raises the dirty flag');
  assert.equal(guard.isDirty(), true);
  assert.equal(guard.mayClose(confirm), false, 'a cancelled warning keeps the draft');
  assert.equal(guard.isDirty(), true, 'draft survives the cancelled close');
  assert.equal(prompts, 1);

  answer = true;
  assert.equal(guard.mayClose(confirm), true, 'confirming lets the dialog close');
  assert.equal(guard.isDirty(), false, 'dirty state cleared after the discard');
  assert.equal(prompts, 2);
  assert.equal(guard.mayClose(confirm), true, 'a now-clean close never prompts again');
  assert.equal(prompts, 2);
});

test('a successful save clears the guard without prompting', () => {
  let prompts = 0;
  const guard = createRoleDraftGuard();
  guard.markDirty();
  guard.clear(); // success path clears before the shared close
  assert.equal(guard.isDirty(), false);
  assert.equal(guard.mayClose(() => { prompts += 1; return false; }), true);
  assert.equal(prompts, 0);
});

test('closeModal consults the role veto before hiding the dialog', async () => {
  const classes = new Set();
  const modal = {
    id: 'role-modal',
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
    assert.equal(classes.has('hidden'), false, 'a vetoed close keeps typed role input');

    modal._mayClose = () => true;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), true, 'a clean/confirmed close hides the dialog');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('the role dialog wires the veto, dirty listeners and a success/reopen clear', () => {
  assert.match(rolesSrc, /import \{ createRoleDraftGuard \} from '\.\/role-draft\.js';/);
  assert.match(rolesSrc, /modal\._roleDraftGuard\s*=\s*roleDraft/);
  assert.match(rolesSrc, /form\.addEventListener\('input', roleDraft\.markDirty\)/);
  assert.match(rolesSrc, /form\.addEventListener\('change', roleDraft\.markDirty\)/);
  assert.match(rolesSrc, /modal\._mayClose\s*=\s*\(\)\s*=>\s*roleDraft\.mayClose\(/);
  assert.match(rolesSrc, /roleDraft\.clear\(\);\s*\n\s*closeModal\('role-modal'\)/);
  const reopens = rolesSrc.match(/_roleDraftGuard\?\.clear\(\);/g) || [];
  assert.equal(reopens.length >= 2, true, 'reopening for create/edit resets the guard');
});
