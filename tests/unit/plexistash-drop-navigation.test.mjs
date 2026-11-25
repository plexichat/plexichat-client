import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const uploadSource = read('../../src/js/suite/apps/plexistash/upload.js');
const cssSource = read('../../src/css/suite/plexistash.css');
const composerSource = read('../../src/js/app/listeners-composer.js');
const attachmentsSource = read('../../src/js/app/attachments.js');

// Minimal event-target stub: record listeners and inspect attributes only.
// No happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why).
function fakeElement(tag = 'div') {
  return {
    tagName: String(tag).toUpperCase(),
    className: '',
    textContent: '',
    children: [],
    attributes: {},
    isConnected: false,
    parent: null,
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
const toasts = [];
let homeVisible = false;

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
  body: fakeElement('body'),
};

// The module installs the document listeners as soon as it loads.
const { ensureStashDropzone } = await import('../../src/js/suite/apps/plexistash/upload.js');
ensureStashDropzone(); // idempotent

function dragEvent(type, { files = true } = {}) {
  let prevented = false;
  return {
    type,
    dataTransfer: {
      types: files ? ['Files'] : ['text/plain'],
      files: files ? [{}] : [],
      items: files ? [{ kind: 'file' }] : [{ kind: 'string' }],
      dropEffect: 'none',
    },
    preventDefault() { prevented = true; },
    get defaultPrevented() { return prevented; },
  };
}

function fire(type, event) {
  for (const handler of listeners.get(type) || []) handler(event);
  return event;
}

function overlay() {
  return home.children.find((child) => child.className === 'plexistash-dropzone');
}

test('a file drop outside the Stash home never navigates away and is not silent', () => {
  homeVisible = false;
  toasts.length = 0;

  const over = fire('dragover', dragEvent('dragover'));
  assert.equal(over.defaultPrevented, true, 'dragover must be cancelled for file drags');

  const drop = fire('drop', dragEvent('drop'));
  assert.equal(drop.defaultPrevented, true, 'the browser must not open the file as a page');
  assert.ok(toasts.some((t) => /Open Stash/.test(t.message)), 'the ignored drop is explained');
});

test('text drags keep their native behaviour', () => {
  homeVisible = false;
  toasts.length = 0;

  assert.equal(fire('dragover', dragEvent('dragover', { files: false })).defaultPrevented, false);
  assert.equal(fire('drop', dragEvent('drop', { files: false })).defaultPrevented, false);
  assert.equal(toasts.length, 0);
});

test('the Stash home shows drop feedback, accepts files, and clears the overlay', async () => {
  homeVisible = true;
  toasts.length = 0;

  const enter = fire('dragenter', dragEvent('dragenter'));
  assert.equal(enter.defaultPrevented, true);
  assert.ok(overlay(), 'an overlay is created while files are dragged over Stash');
  const prompt = overlay().children
    .find((child) => child.tagName === 'DIV')?.children
    .find((child) => child.tagName === 'STRONG')?.textContent;
  assert.match(prompt || '', /Drop files or folders/);

  const over = fire('dragover', dragEvent('dragover'));
  assert.equal(over.dataTransfer.dropEffect, 'copy');

  fire('dragleave', dragEvent('dragleave'));
  assert.equal(overlay(), undefined, 'the depth counter hides the overlay on leave');

  const drop = fire('drop', dragEvent('drop'));
  assert.equal(drop.defaultPrevented, true);
  await Promise.resolve(); // let collectDroppedFiles settle (no matching files here)
});

test('drop handlers cancel file defaults before the Stash-visible gate', () => {
  assert.match(uploadSource, /function isFileDrag\(event\)/);
  assert.match(uploadSource, /types && Array\.from\(transfer\.types\)\.includes\('Files'\)/);
  assert.match(
    uploadSource,
    /addEventListener\('dragover'[\s\S]*?if \(!isFileDrag\(event\)\) return;[\s\S]*?event\.preventDefault\(\);[\s\S]*?if \(!stashHomeVisible\(\)\) return;/,
  );
  assert.match(
    uploadSource,
    /addEventListener\('drop'[\s\S]*?if \(!isFileDrag\(event\)\) return;[\s\S]*?event\.preventDefault\(\);\s*if \(!stashHomeVisible\(\)\) \{/,
  );
  assert.match(uploadSource, /Could not read dropped files/);
});

test('the drop overlay has real visual styling', () => {
  assert.match(cssSource, /\.plexistash-dropzone\s*\{[\s\S]*?position:\s*fixed[\s\S]*?pointer-events:\s*none/);
  assert.match(cssSource, /\.plexistash-dropzone-inner\s*\{[\s\S]*?border:\s*2px dashed/);
});

test('multi-file, rejection, cancel/remove and paste paths stay intact', () => {
  assert.ok(uploadSource.includes('for (const rawFile of list)'), 'all dropped files are processed');
  assert.ok(uploadSource.includes('Could not upload ${file.name}: ${message}'), 'failures name the file');
  assert.match(uploadSource, /classList\.add\('is-cancelled'\)/);
  assert.ok(attachmentsSource.includes('data-remove-index'), 'pending attachments can be removed before send');
  assert.ok(attachmentsSource.includes('is too large (max '), 'size rejections are explained');
  assert.match(composerSource, /const clipboard = e\.clipboardData \|\| e\.originalEvent\?\.clipboardData/);
  assert.match(composerSource, /if \(filesFound\) \{[\s\S]*?e\.preventDefault\(\);[\s\S]*?renderAttachmentPreviews\(\);/);
  assert.match(composerSource, /queueAttachmentError\(file\)/);
});
