// PlexiScript file tabs are drag-reorderable but had no keyboard equivalent.
// These tests dispatch Alt+Arrow on a focused tab and assert the move goes
// through the same reorderFiles() drop-path routine. All assertions project to
// scalar/boolean values only - no deep-diff of happy-dom DOM objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};

const { createProjectFiles } = await import('../../src/js/plexiscript/project-files.js');

function makeHarness() {
  const tabs = document.createElement('div');
  tabs.id = 'ps-file-tabs';
  document.body.appendChild(tabs);
  const state = {
    files: [
      { id: 'f1', name: 'a.js', content: '' },
      { id: 'f2', name: 'b.js', content: '' },
      { id: 'f3', name: 'c.js', content: '' },
    ],
    activeFileId: 'f1',
    filename: 'a.js',
    language: 'javascript',
    dirty: false,
  };
  const ctx = {
    MODAL_ID: 'ps',
    state,
    $: (id) => (id === 'ps-file-tabs' ? tabs : null),
    detectLanguage: () => 'javascript',
    updateCursorPosition() {},
    syncContentBaseline() {},
    updateStatusBar() {},
  };
  const api = createProjectFiles(ctx);
  api.renderFileTabs();
  // Reach the tabs by keyboard the way a browser user does.
  tabs.querySelectorAll('.plexiscript-file-tab').forEach((tab) => { tab.tabIndex = 0; });
  return { state, api, tabs };
}

function orderOf(h) {
  return h.state.files.map((f) => f.id).join(',');
}
function domOrderOf(h) {
  return Array.from(h.tabs.querySelectorAll('.plexiscript-file-tab'))
    .map((tab) => tab.dataset.fileId).join(',');
}
function tabFor(h, id) {
  return h.tabs.querySelector('[data-file-id="' + id + '"]');
}
function key(h, id, init) {
  const tab = tabFor(h, id);
  assert.ok(tab, 'tab ' + id + ' exists');
  tab.focus();
  return tab.dispatchEvent(new window.KeyboardEvent('keydown', {
    bubbles: true, cancelable: true, ...init,
  }));
}

test('Alt+ArrowDown/Up reorders file tabs through the drop path and restores focus', () => {
  const h = makeHarness();
  assert.equal(orderOf(h), 'f1,f2,f3');
  key(h, 'f1', { key: 'ArrowDown', altKey: true });
  assert.equal(orderOf(h), 'f2,f1,f3', 'Alt+ArrowDown moves the focused tab one slot down');
  assert.equal(domOrderOf(h), 'f2,f1,f3', 'rendered tabs mirror the reordered state');
  assert.equal(h.state.activeFileId, 'f1', 'a reorder does not change the active file');
  assert.equal(h.state.dirty, true, 'reorder marks the project dirty like the drop path');
  assert.equal(document.activeElement?.dataset?.fileId, 'f1', 'focus follows the moved tab to its new node');

  // A second press works on the freshly re-rendered tab (same id, new node).
  key(h, 'f1', { key: 'ArrowUp', altKey: true });
  assert.equal(orderOf(h), 'f1,f2,f3', 'Alt+ArrowUp moves it back');
  assert.equal(document.activeElement?.dataset?.fileId, 'f1', 'focus still follows the moved tab');
});

test('Alt+ArrowLeft/Right reorders file tabs too', () => {
  const h = makeHarness();
  key(h, 'f1', { key: 'ArrowRight', altKey: true });
  assert.equal(orderOf(h), 'f2,f1,f3');
  key(h, 'f1', { key: 'ArrowLeft', altKey: true });
  assert.equal(orderOf(h), 'f1,f2,f3');
});

test('plain arrows, other modifiers and boundary Alt+Arrows never reorder', () => {
  const h = makeHarness();
  const live = h.tabs.querySelector('.plexiscript-file-tab-announcer');
  const announcementBefore = live ? live.textContent : '';
  key(h, 'f1', { key: 'ArrowDown' });
  key(h, 'f1', { key: 'ArrowDown', ctrlKey: true });
  key(h, 'f1', { key: 'ArrowDown', shiftKey: true });
  key(h, 'f1', { key: 'ArrowUp', altKey: true });
  key(h, 'f3', { key: 'ArrowDown', altKey: true });
  assert.equal(orderOf(h), 'f1,f2,f3');
  assert.equal(live ? live.textContent : '', announcementBefore,
    'no reorder is announced for plain/modified arrows or boundary Alt+Arrows');
});

test('the Alt+Arrow handler calls the drop-path reorder routine in source', () => {
  const source = fs.readFileSync(
    new URL('../../src/js/plexiscript/project-files.js', import.meta.url), 'utf8',
  );
  assert.match(source, /keyEvent\.altKey && \(/);
  assert.match(source, /reorderFiles\(file\.id, /);
});

test('ALT+Arrow reorder is spoken through one polite live region', () => {
  const h = makeHarness();
  const live = h.tabs.querySelector('.plexiscript-file-tab-announcer');
  assert.ok(live, 'a dedicated reorder announcer is installed');
  assert.equal(live.getAttribute('role'), 'status');
  assert.equal(live.getAttribute('aria-live'), 'polite');
  assert.equal(live.getAttribute('aria-atomic'), 'true');
  assert.equal(live.textContent, '', 'nothing is announced before a move');

  key(h, 'f1', { key: 'ArrowDown', altKey: true });
  assert.equal(live.textContent, 'Moved a.js after b.js', 'moving down names the file and its neighbour');
  assert.equal(h.tabs.querySelectorAll('[aria-live]').length, 1, 're-renders keep exactly one live region');
  assert.equal(document.activeElement?.dataset?.fileId, 'f1', 'focus still follows the moved tab');

  key(h, 'f1', { key: 'ArrowUp', altKey: true });
  assert.equal(live.textContent, 'Moved a.js before b.js', 'moving back up is spoken too');
  assert.equal(h.tabs.querySelectorAll('[aria-live]').length, 1);
});

test('each move writes the live region once, with no duplicate announcements', () => {
  const h = makeHarness();
  const live = h.tabs.querySelector('.plexiscript-file-tab-announcer');
  const written = [];
  let current = '';
  Object.defineProperty(live, 'textContent', {
    configurable: true,
    get() { return current; },
    set(value) { current = String(value); written.push(current); },
  });

  key(h, 'f1', { key: 'ArrowDown', altKey: true });
  assert.equal(written.length, 1, 'one announcement for the keyboard move');
  assert.equal(written[0], 'Moved a.js after b.js');
  key(h, 'f1', { key: 'ArrowUp', altKey: true });
  assert.equal(written.length, 2, 'one announcement per subsequent move');
  assert.equal(written[1], 'Moved a.js before b.js');
  assert.equal(h.tabs.querySelectorAll('[aria-live]').length, 1, 'no second live region is created');

  const source = fs.readFileSync(
    new URL('../../src/js/plexiscript/project-files.js', import.meta.url), 'utf8',
  );
  assert.match(source, /function announceReorder\(message\)/);
  assert.match(source, /message === lastReorderAnnouncement/, 'identical consecutive text is suppressed');
});
