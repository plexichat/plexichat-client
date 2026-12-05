// Regression: a file drop on the Stash home that resolves to zero readable
// files (an empty folder, or entries the browser refuses to read) used to
// vanish silently — collectDroppedFiles() resolved [], the .then() guarded on
// files.length, and the user got no reason. Scalar/fake-DOM checks only, in
// the style of plexistash-drop-navigation.test.mjs (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

function fakeElement(tag = 'div') {
  return {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    children: [],
    attributes: {},
    isConnected: false,
    parent: null,
    dataset: {},
    style: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name]; },
    append(...nodes) {
      for (const node of nodes) {
        node.parent = this;
        node.isConnected = true;
        this.children.push(node);
      }
    },
    appendChild(node) { this.append(node); return node; },
    remove() {
      this.isConnected = false;
      if (this.parent) {
        const i = this.parent.children.indexOf(this);
        if (i >= 0) this.parent.children.splice(i, 1);
        this.parent = null;
      }
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    classList: { add() {}, remove() {}, toggle() {} },
  };
}

const listeners = new Map();
const home = fakeElement();
const body = fakeElement('body');
const toasts = [];
let homeVisible = true;

const win = new Window();
globalThis.window = win;
win.showToast = (message, level) => { toasts.push({ message, level }); };
globalThis.document = {
  querySelector(selector) {
    return selector === '.plexisuite-stash-home' && homeVisible ? home : null;
  },
  addEventListener(type, handler) {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(handler);
  },
  createElement(tag) { return fakeElement(tag); },
  body,
};

// The module installs the document listeners as soon as it loads.
const { ensureStashDropzone } = await import('../../src/js/suite/apps/plexistash/upload.js');
ensureStashDropzone(); // idempotent

function dropEvent(dataTransfer) {
  let prevented = false;
  return {
    type: 'drop',
    dataTransfer,
    preventDefault() { prevented = true; },
    get defaultPrevented() { return prevented; },
  };
}

function fire(type, event) {
  for (const handler of listeners.get(type) || []) handler(event);
  return event;
}

async function flushDrop() {
  // collectDroppedFiles() is async even for the flat-files fallback.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test('a drop with no readable files is explained instead of silently dropped', async () => {
  homeVisible = true;
  toasts.length = 0;

  const event = fire('drop', dropEvent({
    types: ['Files'],
    files: [],
    items: [{ kind: 'file' }],
    dropEffect: 'none',
  }));
  assert.equal(event.defaultPrevented, true, 'the browser must not open the drop as a page');
  await flushDrop();

  const explained = toasts.filter((t) => /No readable files/.test(t.message));
  assert.equal(explained.length, 1, 'the empty drop produces exactly one explanation');
  assert.equal(explained[0].level, 'error');
});

test('an empty-folder drop is explained instead of silently dropped', async () => {
  homeVisible = true;
  toasts.length = 0;

  const emptyDir = {
    name: 'Empty',
    isFile: false,
    isDirectory: true,
    createReader: () => ({ readEntries: (resolve) => resolve([]) }),
  };
  const event = fire('drop', dropEvent({
    types: ['Files'],
    files: [],
    items: [{ kind: 'file', webkitGetAsEntry: () => emptyDir }],
    dropEffect: 'none',
  }));
  assert.equal(event.defaultPrevented, true);
  await flushDrop();

  assert.ok(
    toasts.some((t) => /No readable files/.test(t.message) && t.level === 'error'),
    'dropping a folder containing no files gives a reason',
  );
});

test('a text drop still produces no file-drop toast', async () => {
  homeVisible = true;
  toasts.length = 0;

  const event = fire('drop', dropEvent({
    types: ['text/plain'],
    files: [],
    items: [{ kind: 'string' }],
    dropEffect: 'none',
  }));
  await flushDrop();

  assert.equal(event.defaultPrevented, false, 'text drags keep their native behaviour');
  assert.equal(toasts.length, 0);
});
