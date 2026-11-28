// UX-59 regression: the Regex Tester / filter-builder dialog (#regex-builder-modal)
// accepted typed criteria (a regex pattern, test content and flags), yet its
// overlay, Cancel/X and Escape paths just hid the element. There was no dirty
// state to reset when a pattern was applied (Test Pattern) or the tester was
// reset on reopen, so typed criteria were silently discarded. This is distinct
// from the sibling create-server/create-channel veto. Plain stubs + scalar
// source assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const {
  REGEX_DISCARD_MESSAGE,
  mayDiscardRegexDraft,
  createRegexDraftGuard,
} = await import('../../src/js/modules/servers/parts/regex-draft.js');

const src = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url), 'utf8',
);

test('a dirty criteria close fails closed without an explicit confirmation', () => {
  assert.equal(typeof REGEX_DISCARD_MESSAGE, 'string');
  assert.equal(REGEX_DISCARD_MESSAGE.length > 0, true);
  assert.equal(mayDiscardRegexDraft(false, undefined), true, 'clean closes without a prompt');
  assert.equal(mayDiscardRegexDraft(true, undefined), false, 'no confirmer => never discard silently');
  assert.equal(mayDiscardRegexDraft(true, () => false), false, 'cancelling preserves the criteria');
  assert.equal(mayDiscardRegexDraft(true, () => true), true, 'confirming allows the close');
});

test('typing is dirty; cancelling keeps it; confirming clears it', () => {
  let prompts = 0;
  let answer = false;
  const confirm = (message) => {
    prompts += 1;
    assert.equal(message, REGEX_DISCARD_MESSAGE);
    return answer;
  };
  const guard = createRegexDraftGuard();

  assert.equal(guard.isDirty(), false, 'a freshly opened tester is clean');
  assert.equal(guard.markDirty(), true, 'editing the pattern raises the dirty flag');
  assert.equal(guard.isDirty(), true);

  assert.equal(guard.mayClose(confirm), false, 'a cancelled warning keeps the criteria');
  assert.equal(guard.isDirty(), true, 'the criteria survive the cancelled close');
  assert.equal(prompts, 1);

  answer = true;
  assert.equal(guard.mayClose(confirm), true, 'confirming lets the dialog close');
  assert.equal(guard.isDirty(), false, 'the dirty state is cleared after the discard');
  assert.equal(prompts, 2);

  assert.equal(guard.mayClose(confirm), true, 'a now-clean close never prompts again');
  assert.equal(prompts, 2, 'no extra confirmation was asked');
});

test('applying and resetting reset the dirty state without prompting', () => {
  let prompts = 0;
  const confirm = () => { prompts += 1; return false; };
  const guard = createRegexDraftGuard();

  guard.markDirty();
  guard.clear(); // Test Pattern applies the criteria
  assert.equal(guard.isDirty(), false);
  assert.equal(guard.mayClose(confirm), true, 'no warning after an applied test');

  guard.markDirty();
  guard.clear(); // reopen resets the tester
  assert.equal(guard.isDirty(), false);
  assert.equal(guard.mayClose(confirm), true, 'no warning after a reset');
  assert.equal(prompts, 0, 'neither apply nor reset asked to discard');
});

test('every dismissal path is wired to the shared veto', () => {
  assert.match(src, /import \{ createRegexDraftGuard \} from '\.\/regex-draft\.js';/);
  assert.match(src, /const guard = modal\._regexDraftGuard = createRegexDraftGuard\(\);/);
  assert.match(src, /if \(!guard\.mayClose\(\(message\) => window\.confirm\?\.\(message\)\)\) return;/);
  assert.match(src, /modal\._mayClose = \(\) => guard\.mayClose\(/);
  assert.match(src, /e\.key !== 'Escape' \|\| modal\.classList\.contains\('hidden'\)/);
  assert.match(src, /modal\.addEventListener\('input', guard\.markDirty\)/);
  assert.match(src, /modal\.addEventListener\('change', guard\.markDirty\)/);
});

test('apply and reset clear the dirty state in the dialog', () => {
  const clears = src.match(/guard\.clear\(\)/g) || [];
  assert.equal(clears.length >= 1, true, 'Test Pattern applies and clears the draft');
  assert.match(src, /modal\._regexDraftGuard\?\.clear\(\)/, 'reset on reopen clears the draft');
});

test('closeModal consults the veto before hiding the tester', async () => {
  const classes = new Set();
  const modal = {
    id: 'regex-builder-modal',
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
    assert.equal(classes.has('hidden'), false, 'a vetoed close keeps the typed criteria');

    modal._mayClose = () => true;
    closeModal(modal.id);
    assert.equal(classes.has('hidden'), true, 'a clean/confirmed close hides the dialog');
  } finally {
    globalThis.window = prevWindow;
  }
});
