// PlexiScript file tabs: the clickable label <span> is pointer-only, and the
// focusable role="tab" host had no Enter/Space activation. Keyboard users could
// focus a tab but could not open it. These tests assert the keyboard path runs
// the same switchActiveFile() state change as a pointer click and restores
// focus to the re-rendered tab. Scalar/boolean assertions only - no DOM
// deep-diff.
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
  return { state, api, tabs };
}

function tabFor(h, id) {
  return h.tabs.querySelector('[data-file-id="' + id + '"]');
}
function press(h, id, keyName) {
  const tab = tabFor(h, id);
  assert.ok(tab, 'tab ' + id + ' exists');
  tab.focus();
  return tab.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: keyName, bubbles: true, cancelable: true,
  }));
}

test('the clickable label stays pointer-only; the tab host is the focusable activator', () => {
  const h = makeHarness();
  const tab = tabFor(h, 'f2');
  const label = tab.querySelector('.plexiscript-file-tab-label');
  assert.equal(label.tagName, 'SPAN', 'the click target is a span');
  assert.equal(label.hasAttribute('tabindex'), false, 'label is not a second tab stop');
  assert.equal(label.hasAttribute('role'), false, 'label has no interactive role of its own');
  assert.equal(tab.getAttribute('role'), 'tab', 'the host carries the interactive role');
  assert.equal(tabFor(h, 'f1').getAttribute('tabindex'), '0', 'only the active host is in the tab order');
  assert.equal(tab.getAttribute('tabindex'), '-1', 'inactive tabs are not separate tab stops');
});

test('Enter opens the focused file through the same state path as a click', () => {
  const h = makeHarness();
  const beforeNode = tabFor(h, 'f2');
  press(h, 'f2', 'Enter');
  assert.equal(h.state.activeFileId, 'f2', 'Enter switches the active file');
  assert.equal(h.state.filename, 'b.js', 'the open file metadata follows');
  assert.equal(tabFor(h, 'f2').getAttribute('aria-selected'), 'true', 'aria-selected mirrors the new active tab');
  assert.equal(tabFor(h, 'f1').getAttribute('aria-selected'), 'false', 'the old tab is deselected');
  assert.notEqual(tabFor(h, 'f2'), beforeNode, 'renderFileTabs rebuilt the tab nodes');
  assert.equal(document.activeElement?.dataset?.fileId, 'f2', 'focus is restored to the activated tab node');
});

test('Space activates the focused file tab too', () => {
  const h = makeHarness();
  press(h, 'f3', ' ');
  assert.equal(h.state.activeFileId, 'f3', 'Space switches the active file');
  assert.equal(document.activeElement?.dataset?.fileId, 'f3', 'focus follows the activated tab');
});

test('the pointer click on the label still opens the same file', () => {
  const h = makeHarness();
  const label = tabFor(h, 'f2').querySelector('.plexiscript-file-tab-label');
  label.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(h.state.activeFileId, 'f2', 'pointer path is unchanged');
});

test('unrelated keys never switch the active file', () => {
  const h = makeHarness();
  press(h, 'f2', 'ArrowDown');
  press(h, 'f2', 'Escape');
  press(h, 'f2', 'a');
  assert.equal(h.state.activeFileId, 'f1', 'only Enter/Space activate');
});

test('Enter on the already-active tab is a harmless no-op that keeps focus', () => {
  const h = makeHarness();
  press(h, 'f1', 'Enter');
  assert.equal(h.state.activeFileId, 'f1');
  assert.equal(document.activeElement?.dataset?.fileId, 'f1');
});

test('the keyboard activation shares switchActiveFile and restores focus in source', () => {
  const source = fs.readFileSync(
    new URL('../../src/js/plexiscript/project-files.js', import.meta.url), 'utf8',
  );
  assert.match(source, /activateEvent\.key !== "Enter" && activateEvent\.key !== " "/);
  assert.match(source, /switchActiveFile\(file\.id\);\s*\n\s*var activated = tabs\.querySelector/);
  assert.match(source, /if \(activated\) activated\.focus\(\);/);
});
