// Reduced-motion regression for PlexiScribe note jumps.
// These functions used to call el.scrollIntoView({ behavior: "smooth" })
// unconditionally. A CSS @media (prefers-reduced-motion: reduce) rule cannot
// override the JS behavior option, so reduced-motion users still got an
// animated scroll. Each jump must fall back to an instant ("auto") scroll.

import test from 'node:test';
import assert from 'node:assert/strict';

const scrolls = [];
let reduceMotion = false;

globalThis.window = {
  matchMedia(query) {
    assert.equal(query, '(prefers-reduced-motion: reduce)');
    return { matches: reduceMotion };
  },
  getSelection() { return null; },
  addEventListener() {},
};
globalThis.document = {
  addEventListener() {},
  createRange() { return { selectNodeContents() {}, collapse() {} }; },
};

const { createNotesUi } = await import('../../src/js/plexiscribe/notes-ui.js');

function scrollEl() {
  return { scrollIntoView(o) { scrolls.push(o); } };
}
const item = scrollEl();
const sup = scrollEl();
const section = {
  classList: { toggle() {} },
  querySelectorAll() { return []; },
  querySelector() { return item; },
  scrollIntoView(o) { scrolls.push(o); },
};
const ref = {
  getAttribute(name) {
    if (name === 'data-note-id') return 'n-1';
    if (name === 'data-note-type') return 'footnote';
    if (name === 'data-note-number') return '1';
    if (name === 'data-note-text') return 'note';
    return null;
  },
  scrollIntoView(o) { scrolls.push(o); },
};
const editor = {
  querySelector() { return sup; },
  querySelectorAll() { return [ref]; },
  addEventListener() {},
};

const ctx = {
  MODAL_ID: 'x',
  state: {},
  $: (sel) => {
    if (sel === 'x-notes') return section;
    if (sel === 'x-editor-wrap') return { appendChild() {} };
    return null;
  },
  emitGranularOps() {},
  pushUndoSnapshot() {},
  persistSnapshot() { return Promise.resolve(); },
  editorRoot() { return editor; },
};
const ui = createNotesUi(ctx);

function capture(fn) {
  scrolls.length = 0;
  fn();
  assert.ok(scrolls.length >= 1, 'must issue at least one scroll');
  return scrolls[0];
}

const jumps = {
  jumpToNote: () => ui.jumpToNote('n-1'),
  jumpToReference: () => ui.jumpToReference('n-1'),
  showNotes: () => ui.showNotes(),
  navigateNotes: () => ui.navigateNotes(1),
};

for (const [name, fn] of Object.entries(jumps)) {
  test(`${name}: normal-motion users keep the smooth scroll`, () => {
    reduceMotion = false;
    assert.equal(capture(fn).behavior, 'smooth');
  });
  test(`${name}: reduced-motion users get an instant scroll`, () => {
    reduceMotion = true;
    assert.equal(capture(fn).behavior, 'auto');
  });
}
