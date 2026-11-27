// A11Y regression: PlexiScript's VCS workbench "N staged / M unstaged"
// summary was a retained bare span rewritten by render() on open, stage
// toggles and commits, with no status role, live region or accessible name.
// The span now declares named polite status semantics and every update path
// mirrors the painted text into aria-label through one shared helper.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const SRC = readFileSync(
  new URL('../../src/js/plexiscript/vcs-workbench.js', import.meta.url), 'utf8',
);

const {
  stagingSummaryLabel,
  syncStagingSummary,
} = await import('../../src/js/plexiscript/staging-summary-aria.js?staging-summary-a11y');

const FILES = [
  { id: 'a', name: 'app.js', content: 'a' },
  { id: 'b', name: 'utils.js', content: 'b' },
  { id: 'c', name: 'README.md', content: 'c' },
];

test('summary markup declares a named polite status role', () => {
  assert.match(
    SRC,
    /class="ps-vcs-summary" role="status" aria-live="polite" aria-label="0 staged \\u00b7 0 unstaged"/,
    'initial span carries status, live and name',
  );
  assert.match(SRC, /import \{ syncStagingSummary \} from '\.\/staging-summary-aria\.js'/);
  assert.match(SRC, /syncStagingSummary\(summary, state\.files \|\| \[\], stagedIds\(\)\)/);
  assert.doesNotMatch(SRC, /summary\.textContent\s*=/, 'no bare text-only write path remains');
});

test('stagingSummaryLabel mirrors the painted staging counts', () => {
  assert.equal(stagingSummaryLabel([], []), '0 staged \u00b7 0 unstaged');
  assert.equal(stagingSummaryLabel(FILES, ['b']), '1 staged \u00b7 2 unstaged');
  assert.equal(stagingSummaryLabel(FILES, ['a', 'c']), '2 staged \u00b7 1 unstaged');
  assert.equal(stagingSummaryLabel(FILES, ['a', 'b', 'c']), '3 staged \u00b7 0 unstaged');
});

test('sync mirrors every retained-node rewrite into the accessible name', () => {
  const win = new Window();
  const el = win.document.createElement('span');
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  assert.equal(syncStagingSummary(null, FILES, ['b']), false);
  assert.equal(syncStagingSummary(el, FILES, ['b']), true);
  assert.equal(el.textContent, '1 staged \u00b7 2 unstaged');
  assert.equal(el.getAttribute('aria-label'), el.textContent);
  // Same retained node, later update: name follows, never goes stale.
  syncStagingSummary(el, FILES, ['a', 'c']);
  assert.equal(el.textContent, '2 staged \u00b7 1 unstaged');
  assert.equal(el.getAttribute('aria-label'), el.textContent);
  syncStagingSummary(el, [], []);
  assert.equal(el.textContent, '0 staged \u00b7 0 unstaged');
  assert.equal(el.getAttribute('aria-label'), el.textContent);
  assert.equal(el.getAttribute('role'), 'status');
  assert.equal(el.getAttribute('aria-live'), 'polite');
});

test('render keeps the workbench counter named on every update path', async () => {
  const win = new Window({ url: 'https://plexichat.example/plexiscript' });
  globalThis.window = win;
  globalThis.document = win.document;
  win.showToast = () => {};
  globalThis.showToast = win.showToast;

  const { createVcsWorkbench } = await import('../../src/js/plexiscript/vcs-workbench.js?staging-summary-ui');
  const ctx = {
    MODAL_ID: 'ps-modal',
    state: { files: FILES.slice(), commits: [], stagedFileIds: ['b'] },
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
  const api = createVcsWorkbench(ctx);
  api.open();
  const panel = document.querySelector('#plexiscript-vcs-workbench');
  assert.ok(panel, 'workbench mounted');
  const summary = panel.querySelector('.ps-vcs-summary');
  assert.ok(summary, 'summary counter present');
  assert.equal(summary.getAttribute('role'), 'status');
  assert.equal(summary.getAttribute('aria-live'), 'polite');
  assert.equal(summary.textContent, '1 staged \u00b7 2 unstaged');
  assert.equal(summary.getAttribute('aria-label'), summary.textContent);

  // Stage-toggle update path routes through render() again on the retained node.
  const check = [...panel.querySelectorAll('.ps-vcs-file-check')]
    .find((c) => c.getAttribute('aria-label') === 'Stage app.js');
  assert.ok(check, 'unstaged file checkbox present');
  check.checked = true;
  check.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(summary.textContent, '2 staged \u00b7 1 unstaged');
  assert.equal(summary.getAttribute('aria-label'), summary.textContent,
    'name synced after stage toggle');
  api.close();
});
