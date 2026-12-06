// A11Y regression: PlexiScript's VCS commit-message character counter is a
// retained visual-only "N/200" span. With no role or accessible name a screen
// reader hears a bare ratio, and because the node is reused, a name painted
// only into the initial markup would go stale on every keystroke. The counter
// now carries role=status (aria-live=off so per-keystroke updates do not spam
// the live region) plus an aria-label rewritten alongside the visible text on
// every input update. Scalar/attribute assertions only: no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/plexiscript' });
globalThis.window = win;
globalThis.document = win.document;
win.showToast = () => {};
globalThis.showToast = win.showToast;

const { createVcsWorkbench } = await import('../../src/js/plexiscript/vcs-workbench.js');
const { commitCounterLabel, MAX_COMMIT_MESSAGE_LENGTH } = await import('../../src/js/plexiscript/commit-message-editor.js');

function baseCtx() {
  return {
    MODAL_ID: 'ps-modal',
    state: { files: [], commits: [], stagedFileIds: [] },
    $: () => null,
    escapeHtmlText: (v) => String(v),
    detectLanguage: () => 'javascript',
    updateCursorPosition() {},
    syncContentBaseline() {},
    currentActiveFile: () => null,
    flushActiveFileContent() {},
    renderFileTabs() {},
    updateStatusBar() {},
    persistSnapshot() {},
  };
}

test('VCS counter markup declares a named, non-spamming status role', () => {
  const src = readFileSync(
    new URL('../../src/js/plexiscript/vcs-workbench.js', import.meta.url),
    'utf8',
  );
  assert.match(
    src,
    /class="ps-vcs-counter" role="status" aria-live="off" aria-label="0 of 200 characters used"/,
    'initial counter markup must carry role, non-spamming live semantics and a name',
  );
});

test('commitCounterLabel mirrors the visible counter length', () => {
  assert.equal(commitCounterLabel(''), '0 of 200 characters used');
  assert.equal(commitCounterLabel('abc'), '3 of 200 characters used');
  assert.equal(
    commitCounterLabel('x'.repeat(MAX_COMMIT_MESSAGE_LENGTH + 5)),
    '205 of 200 characters used',
  );
});

test('VCS counter accessible name stays in sync with visible text on every update', () => {
  document.body.innerHTML = '';
  const api = createVcsWorkbench(baseCtx());
  api.open();
  const panel = document.querySelector('#plexiscript-vcs-workbench');
  assert.ok(panel, 'workbench mounted');
  const input = panel.querySelector('.ps-vcs-message-input');
  const counter = panel.querySelector('.ps-vcs-counter');
  assert.ok(input && counter, 'editor and counter present');
  assert.equal(counter.getAttribute('role'), 'status');
  assert.equal(counter.getAttribute('aria-live'), 'off', 'no per-keystroke live spam');
  assert.equal(counter.textContent, '0/200');
  assert.equal(counter.getAttribute('aria-label'), '0 of 200 characters used');

  input.value = 'fix parser';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(counter.textContent, '10/200', 'visible text updated');
  assert.equal(counter.getAttribute('aria-label'), '10 of 200 characters used', 'name synced');

  input.value = '';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(counter.textContent, '0/200');
  assert.equal(counter.getAttribute('aria-label'), '0 of 200 characters used', 'reset name in sync');

  input.value = 'x'.repeat(201);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(counter.textContent, '201/200');
  assert.equal(counter.getAttribute('aria-label'), '201 of 200 characters used', 'over-limit name in sync');
  assert.equal(counter.classList.contains('over-limit'), true, 'over-limit cue retained');
  api.close();
});
