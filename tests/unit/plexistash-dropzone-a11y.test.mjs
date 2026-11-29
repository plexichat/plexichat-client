import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Scalar/attribute regression checks only - no happy-dom DOM deep-diffs.
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const uploadSource = read('../../src/js/suite/apps/plexistash/upload.js');
const cssSource = read('../../src/css/suite/plexistash.css');

function fakeElement(tag = 'div') {
  return {
    tagName: String(tag).toUpperCase(), className: '', textContent: '',
    children: [], attributes: {}, isConnected: false, parent: null,
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name]; },
    append(...nodes) {
      for (const node of nodes) {
        node.parent = this; node.isConnected = true; this.children.push(node);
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
    querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} },
  };
}

const listeners = new Map();
const home = fakeElement();
const body = fakeElement('body');
let homeVisible = false;
globalThis.window = { showToast() {}, dispatchEvent() {} };
globalThis.document = {
  querySelector(sel) { return sel === '.plexisuite-stash-home' && homeVisible ? home : null; },
  addEventListener(type, handler) {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(handler);
  },
  createElement(tag) { return fakeElement(tag); },
  body,
};

const { ensureStashDropzone } = await import('../../src/js/suite/apps/plexistash/upload.js');
ensureStashDropzone();

function dragEvent(type) {
  let prevented = false;
  return {
    type,
    dataTransfer: {
      types: ['Files'], files: [{}],
      items: [{ kind: 'file' }], dropEffect: 'none',
    },
    preventDefault() { prevented = true; },
    get defaultPrevented() { return prevented; },
  };
}
function fire(type, event) {
  for (const handler of listeners.get(type) || []) handler(event);
  return event;
}
function liveRegion() {
  return body.children.find((child) => child.className === 'plexistash-dropzone-live');
}

test('drop state is announced by a persistent polite role=status region', () => {
  homeVisible = true;
  const region = liveRegion();
  assert.ok(region, 'a live region is installed before the first drag');
  assert.equal(region.getAttribute('role'), 'status');
  assert.equal(region.getAttribute('aria-live'), 'polite');
  assert.equal(region.getAttribute('aria-atomic'), 'true');
  assert.equal(region.textContent, '');
  fire('dragenter', dragEvent('dragenter'));
  assert.match(region.textContent, /Drop files or folders/);
  fire('dragleave', dragEvent('dragleave'));
  assert.equal(region.textContent, '', 'the hint is cleared when the drag ends');
});

test('the visual overlay stays aria-hidden so the hint is announced once', () => {
  assert.match(uploadSource, /dropOverlay\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(uploadSource, /function ensureDropAnnouncer\(\)/);
  assert.match(uploadSource, /setDropAnnouncement\(ensureDropAnnouncer\(\), 'Drop files or folders to upload to Stash'\)/);
  assert.match(uploadSource, /setDropAnnouncement\(dropAnnouncer, ''\)/);
});

test('the live hint is visually hidden without display:none', () => {
  const rule = /\.plexistash-dropzone-live\s*\{([^}]*)\}/.exec(cssSource);
  assert.ok(rule, 'the live hint must carry a visual-hiding CSS rule');
  const block = rule[1];
  assert.match(block, /position:\s*absolute/, 'the hint is taken out of flow');
  assert.match(
    block,
    /(?:clip-path:\s*inset\(50%\)|clip:\s*rect\(0,\s*0,\s*0,\s*0\))/,
    'the hint is clipped to a 1px box; clip-path: inset(50%) is the stylelint-safe equivalent of clip: rect(0, 0, 0, 0)',
  );
  assert.doesNotMatch(block, /display:\s*none/, 'display:none would hide the hint from assistive tech');
});
