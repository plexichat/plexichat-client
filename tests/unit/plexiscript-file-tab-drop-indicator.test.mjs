// PlexiScript file tabs are drag-reorderable, but the drag path used to give
// no visual cue for the drop target: `dragover` only set dropEffect and the
// CSS styled the dragged tab with no marker on the tab that would receive it.
// This guard keeps an affordable drop indicator present. Every assertion is
// scalar/boolean or a bounded source-string check - no happy-dom DOM deep-diff.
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

const src = fs.readFileSync(
  new URL('../../src/js/plexiscript/project-files.js', import.meta.url), 'utf8',
);
const css = fs.readFileSync(
  new URL('../../src/css/features/plexiscript.css', import.meta.url), 'utf8',
);

// Bounded CSS-text projection: read one rule body, assert on scalar substrings.
function ruleBody(selector) {
  const anchor = selector + ' {';
  const at = css.indexOf(anchor);
  assert.ok(at !== -1, 'missing CSS rule: ' + selector);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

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

const dataTransfer = {
  effectAllowed: '', dropEffect: '',
  setData() {}, getData() { return ''; },
};
function dragEvent(type) {
  const ev = new window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: dataTransfer, configurable: true });
  return ev;
}
function markedCount(h) {
  return h.tabs.querySelectorAll('.plexiscript-file-tab.drop-target').length;
}

test('CSS paints an inset accent drop indicator on the hovered file tab', () => {
  const body = ruleBody('.plexiscript-file-tab.drop-target');
  assert.ok(body.includes('box-shadow:'), 'drop indicator paints a box-shadow');
  assert.ok(body.includes('inset'), 'indicator is inset so tab layout never shifts');
  assert.ok(body.includes('var(--accent)'), 'indicator uses the accent colour');
});

test('drag handlers add and clear the drop-target class', () => {
  for (const needle of [
    'addEventListener("dragenter"',
    'addEventListener("dragleave"',
    'classList.add("drop-target")',
    'function clearDropTargets()',
    'classList.remove("drop-target")',
  ]) {
    assert.ok(src.includes(needle), 'missing source affordance: ' + needle);
  }
});

test('dragenter/dragover mark the hovered tab as the drop target', () => {
  const h = makeHarness();
  const target = tabFor(h, 'f2');
  target.dispatchEvent(dragEvent('dragenter'));
  assert.equal(target.classList.contains('drop-target'), true);
  target.dispatchEvent(dragEvent('dragover'));
  assert.equal(target.classList.contains('drop-target'), true);
  assert.equal(target.classList.contains('dragging'), false);
});

test('only one tab shows the drop indicator at a time', () => {
  const h = makeHarness();
  const a = tabFor(h, 'f1');
  const b = tabFor(h, 'f2');
  a.dispatchEvent(dragEvent('dragover'));
  assert.equal(a.classList.contains('drop-target'), true);
  assert.equal(markedCount(h), 1);
  b.dispatchEvent(dragEvent('dragover'));
  assert.equal(a.classList.contains('drop-target'), false);
  assert.equal(b.classList.contains('drop-target'), true);
  assert.equal(markedCount(h), 1);
});

test('dragleave, dragend and drop clear the drop indicator', () => {
  const h = makeHarness();
  const target = tabFor(h, 'f2');
  target.dispatchEvent(dragEvent('dragover'));
  assert.equal(markedCount(h), 1);
  target.dispatchEvent(dragEvent('dragleave'));
  assert.equal(markedCount(h), 0);

  target.dispatchEvent(dragEvent('dragover'));
  assert.equal(markedCount(h), 1);
  tabFor(h, 'f1').dispatchEvent(dragEvent('dragend'));
  assert.equal(markedCount(h), 0);

  target.dispatchEvent(dragEvent('dragover'));
  assert.equal(markedCount(h), 1);
  target.dispatchEvent(dragEvent('drop'));
  assert.equal(markedCount(h), 0);
});
