// A11Y regression: PlexiScript's local VCS overlay panels are opened by clicks
// (toolbar Commit button / Ctrl+Shift+G, and the per-commit and per-file Diff
// buttons). Each panel is appended to document.body at the end of the DOM, so
// focus stayed on the trigger and keyboard users could neither drive the panel
// nor dismiss it without a long Tab tour. The panels now move focus inside on
// open. Scalar/attribute assertions only -- no DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/plexiscript' });
globalThis.window = win;
globalThis.document = win.document;
win.showToast = () => {};
globalThis.showToast = win.showToast;

const { createVcsPanel } = await import('../../src/js/plexiscript/vcs-panel.js');
const { createVcsWorkbench } = await import('../../src/js/plexiscript/vcs-workbench.js');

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

function fixture(makeApi) {
  document.body.innerHTML = '';
  const ctx = baseCtx();
  const api = makeApi(ctx);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.textContent = 'Open';
  document.body.appendChild(trigger);
  trigger.focus();
  return { api, ctx, trigger };
}

afterEach(() => { document.body.innerHTML = ''; });

test('click-opened PlexiScript commit panel moves focus into the panel', () => {
  const { api, trigger } = fixture(createVcsPanel);
  trigger.addEventListener('click', api.openCommitPanel);
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
  trigger.click();
  const panel = document.querySelector('.plexiscript-commit-panel');
  assert.ok(panel, 'commit panel mounted');
  assert.equal(panel.contains(document.activeElement), true, 'focus inside commit panel');
  assert.equal(document.activeElement === panel.querySelector('input[aria-label="Commit message"]'), true, 'focus on commit field');
});

test('click-opened PlexiScript commit diff panel moves focus into the panel', () => {
  const { api, ctx, trigger } = fixture(createVcsPanel);
  ctx.state.commits = [{ id: 'c1', message: 'first', timestamp: Date.now(), files: [{ name: 'app.js', content: 'a' }] }];
  trigger.addEventListener('click', api.openCommitPanel);
  trigger.click();
  const diffBtn = document.querySelector('.plexiscript-commit-row .btn-secondary');
  assert.ok(diffBtn, 'commit row exposes a Diff button');
  diffBtn.focus();
  assert.equal(document.activeElement === diffBtn, true, 'Diff trigger focused before open');
  diffBtn.click();
  const diff = document.querySelector('.plexiscript-diff-panel');
  assert.ok(diff, 'diff panel mounted');
  assert.equal(diff.contains(document.activeElement), true, 'focus inside diff panel');
  assert.equal(document.activeElement === diff.querySelector('button[aria-label="Close file diff"]'), true, 'focus on close control');
});

test('click-opened PlexiScript VCS workbench moves focus into the panel', () => {
  const { api, trigger } = fixture(createVcsWorkbench);
  trigger.addEventListener('click', () => api.open());
  assert.equal(document.activeElement === trigger, true, 'trigger focused before open');
  trigger.click();
  const panel = document.querySelector('#plexiscript-vcs-workbench');
  assert.ok(panel, 'workbench mounted');
  assert.equal(panel.contains(document.activeElement), true, 'focus inside workbench');
  assert.equal(document.activeElement === panel.querySelector('.ps-vcs-message-input'), true, 'focus on commit message field');
});

test('click-opened PlexiScript VCS diff panel moves focus into the panel', () => {
  const { api, ctx, trigger } = fixture(createVcsWorkbench);
  ctx.state.files = [{ id: 'a', name: 'app.js', content: 'a' }];
  trigger.addEventListener('click', () => api.open());
  trigger.click();
  const diffBtn = document.querySelector('.ps-vcs-diff-btn');
  assert.ok(diffBtn, 'file row exposes a Diff button');
  diffBtn.focus();
  diffBtn.click();
  const diff = document.querySelector('#plexiscript-vcs-diff');
  assert.ok(diff, 'diff panel mounted');
  assert.equal(diff.contains(document.activeElement), true, 'focus inside diff panel');
  assert.equal(document.activeElement === diff.querySelector('button[aria-label="Close diff panel"]'), true, 'focus on close control');
});
