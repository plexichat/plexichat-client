// Regression: PlexiScript's toolbar Find / Replace buttons toggle the custom
// find bar (a disclosure region) but, unlike their sibling terminal toggle,
// declared no aria-expanded and never wrote it. Assistive tech announced two
// static buttons with no way to tell whether the bar was open, and a toolbar
// re-render reset the markup to its collapsed default regardless of state.
// Scalar/attribute assertions only: plain stubs capture setAttribute calls;
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setFindReplaceExpanded } from '../../src/js/plexiscript/find-expanded-aria.js';
import { createFindReplace } from '../../src/js/plexiscript/findreplace.js';

const MODAL_ID = 'ps-fr-expand';

function stubEl() {
  const classes = new Set();
  const el = {
    attrs: {},
    innerHTML: '',
    style: {},
    setAttribute(n, v) { el.attrs[n] = String(v); },
    getAttribute(n) { return el.attrs[n] ?? null; },
    addEventListener() {},
    removeEventListener() {},
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        const next = force === undefined ? !classes.has(c) : Boolean(force);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
    },
  };
  return el;
}

function harness() {
  const find = stubEl();
  const replace = stubEl();
  const els = { [`${MODAL_ID}-find`]: find, [`${MODAL_ID}-replace`]: replace };
  const wrap = { insertBefore() {} };
  const container = { parentNode: wrap };
  const editorDom = { parentNode: container };
  const state = { editor: { dom: editorDom }, filename: 'x.js', language: 'javascript' };
  globalThis.document = { createElement() { return stubEl(); } };
  const ctx = {
    MODAL_ID,
    state,
    $(id) { return els[id] || null; },
    updateCursorPosition() {},
    onLocalContentChange() {},
  };
  return { api: createFindReplace(ctx), find, replace };
}

test('setFindReplaceExpanded writes exact expanded state and controls id', () => {
  const b = stubEl();
  assert.equal(setFindReplaceExpanded(b, true, `${MODAL_ID}-findbar`), 'true');
  assert.equal(b.getAttribute('aria-expanded'), 'true');
  assert.equal(b.getAttribute('aria-controls'), `${MODAL_ID}-findbar`);
  assert.equal(setFindReplaceExpanded(b, false, `${MODAL_ID}-findbar`), 'false');
  assert.equal(b.getAttribute('aria-expanded'), 'false');
  assert.equal(b.getAttribute('aria-controls'), `${MODAL_ID}-findbar`);
});

test('setFindReplaceExpanded tolerates a missing trigger', () => {
  assert.equal(setFindReplaceExpanded(null, true, 'x'), 'true');
  assert.equal(setFindReplaceExpanded(undefined, false), 'false');
});

test('open paints both sibling triggers expanded with the bar controls id', () => {
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = () => 0; // suppress deferred focus; no DOM required
  try {
    const h = harness();
    h.api.openFindReplace(false);
    assert.equal(h.find.getAttribute('aria-expanded'), 'true');
    assert.equal(h.replace.getAttribute('aria-expanded'), 'true');
    assert.equal(h.find.getAttribute('aria-controls'), `${MODAL_ID}-findbar`);
    assert.equal(h.replace.getAttribute('aria-controls'), `${MODAL_ID}-findbar`);
  } finally {
    globalThis.setTimeout = realTimeout;
  }
});

test('close repaints both sibling triggers collapsed', () => {
  const realTimeout = globalThis.setTimeout;
  globalThis.setTimeout = () => 0;
  try {
    const h = harness();
    h.api.openFindReplace(false);
    h.api.closeFindReplace();
    assert.equal(h.find.getAttribute('aria-expanded'), 'false');
    assert.equal(h.replace.getAttribute('aria-expanded'), 'false');
    // A toggle-off click (open while already open) must not leave stale state.
    h.api.openFindReplace(false);
    h.api.openFindReplace(false);
    assert.equal(h.find.getAttribute('aria-expanded'), 'false');
    assert.equal(h.replace.getAttribute('aria-expanded'), 'false');
  } finally {
    globalThis.setTimeout = realTimeout;
  }
});

test('toolbar markup starts both triggers collapsed and wired to the find bar', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');
  for (const [id, title] of [['find', 'Find (Ctrl+F)'], ['replace', 'Replace (Ctrl+H)']]) {
    const line = src.split('\n').find((l) => l.includes(`'-${id}" title="${title}"`));
    assert.ok(line, `${id} toolbar button present`);
    assert.equal(
      line.includes(`aria-controls="' + MODAL_ID + '-findbar" aria-expanded="false"`),
      true,
      line,
    );
  }
});

test('open and close paths paint through the shared sync helper', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/findreplace.js', import.meta.url), 'utf8');
  assert.equal(src.includes('function syncFindReplaceTriggers(open) {'), true);
  assert.equal(src.includes('setFindReplaceExpanded($(MODAL_ID + "-find"), open, controlsId);'), true);
  assert.equal(src.includes('setFindReplaceExpanded($(MODAL_ID + "-replace"), open, controlsId);'), true);
  assert.equal(src.includes('syncFindReplaceTriggers(true);'), true, 'sync on open/render');
  assert.equal(src.includes('syncFindReplaceTriggers(false);'), true, 'sync on close');
});
