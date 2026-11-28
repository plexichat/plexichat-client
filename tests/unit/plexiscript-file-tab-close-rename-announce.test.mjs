// UX-58: plain-stub node test - PlexiScript file-tab close/rename announcements. No happy-dom, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

class El {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this._className = '';
    this._text = '';
    this.listeners = new Map();
    this.dataset = {};
    this.style = { setProperty() {}, removeProperty() {} };
    this.id = '';
    this.type = '';
    this.value = '';
    this.title = '';
    this.tabIndex = -1;
    this.draggable = false;
    const self = this;
    this.classList = {
      add(...names) {
        names.forEach((n) => { if (!self._classes().includes(n)) self._className = (self._className + ' ' + n).trim(); });
      },
      remove(...names) { self._className = self._classes().filter((n) => !names.includes(n)).join(' '); },
      contains(n) { return self._classes().includes(n); },
      toggle(n, force) {
        const has = self._classes().includes(n);
        const want = force === undefined ? !has : !!force;
        if (want) this.add(n); else this.remove(n);
        return want;
      },
    };
  }
  _classes() { return this._className.split(/\s+/).filter(Boolean); }
  get className() { return this._className; }
  set className(v) { this._className = String(v); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) {
    this.children.forEach((c) => { c.parentNode = null; });
    this.children = [];
    this._text = String(v);
  }
  get innerHTML() { return this._text; }
  set innerHTML(v) {
    if (String(v) === '') {
      this.children.forEach((c) => { c.parentNode = null; });
      this.children = [];
      this._text = '';
    }
  }
  setAttribute(n, v) {
    this.attrs.set(String(n), String(v));
    if (n === 'id') this.id = String(v);
    if (n === 'data-file-id') this.dataset.fileId = String(v);
  }
  getAttribute(n) { const v = this.attrs.get(String(n)); return v === undefined ? null : v; }
  removeAttribute(n) { this.attrs.delete(String(n)); }
  hasAttribute(n) { return this.attrs.has(String(n)); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) {
    const i = this.children.indexOf(ref);
    c.parentNode = this;
    if (i < 0) this.children.push(c); else this.children.splice(i, 0, c);
    return c;
  }
  replaceWith(node) {
    const p = this.parentNode;
    if (!p) return;
    const i = p.children.indexOf(this);
    if (i < 0) return;
    node.parentNode = p;
    p.children[i] = node;
    this.parentNode = null;
  }
  remove() {
    const p = this.parentNode;
    if (!p) return;
    const i = p.children.indexOf(this);
    if (i >= 0) p.children.splice(i, 1);
    this.parentNode = null;
  }
  contains(node) { return node === this || this.children.some((c) => c.contains(node)); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type) || [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  dispatch(type, ev = {}) { (this.listeners.get(type) || []).slice().forEach((fn) => fn(ev)); }
  focus() { doc.activeElement = this; }
  select() {}
  get childElementCount() { return this.children.length; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const selectors = String(sel).split(',').map((s) => s.trim()).filter(Boolean);
    const walk = (node) => {
      for (const c of node.children) {
        if (selectors.some((s) => matches(c, s))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}
function matches(el, sel) {
  let m;
  if ((m = /^\[([^\]=]+)=["']([^"']*)["']\]$/.exec(sel))) return el.getAttribute(m[1]) === m[2];
  if ((m = /^\[([^\]]+)\]$/.exec(sel))) return el.hasAttribute(m[1]);
  if (sel.startsWith('.')) return sel.slice(1).split('.').every((c) => el.classList.contains(c));
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  return el.tagName === sel.toUpperCase();
}

const doc = {
  body: new El('body'),
  documentElement: new El('html'),
  activeElement: null,
  createElement: (tag) => new El(tag),
  getElementById: () => null,
  contains: (node) => doc.body.contains(node),
};
globalThis.document = doc;
globalThis.window = {
  location: { origin: 'https://example.test', href: 'https://example.test/', protocol: 'https:' },
  localStorage: { getItem() {}, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' },
};
Object.defineProperty(globalThis, 'navigator', { value: globalThis.window.navigator, configurable: true });

const { createProjectFiles } = await import(
  '../../src/js/plexiscript/project-files.js'
);

function harness() {
  const tabs = new El('div');
  tabs.id = 'ps-file-tabs';
  doc.body.appendChild(tabs);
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
  return { api, state, tabs, live: tabs.querySelector('.plexiscript-file-tab-announcer') };
}

test('closing a tab announces the closed name and lands focus on the active tab', () => {
  const h = harness();
  assert.ok(h.live, 'one polite live region is installed');
  assert.equal(h.live.getAttribute('aria-live'), 'polite');
  h.tabs.querySelector('[data-file-id="f2"]').focus();
  h.api.deleteFile('f2');
  assert.equal(h.live.textContent, 'Closed b.js', 'the closed file is named');
  assert.equal(doc.activeElement?.dataset?.fileId, 'f1', 'focus lands on the active tab, not <body>');
  assert.equal(h.tabs.querySelectorAll('[aria-live]').length, 1, 'no second live region');
});

test('closing the active tab announces and focuses its successor', () => {
  const h = harness();
  h.api.deleteFile('f1');
  assert.equal(h.live.textContent, 'Closed a.js');
  assert.equal(doc.activeElement?.dataset?.fileId, 'f2', 'the first remaining file gets focus');
  assert.equal(h.state.activeFileId, 'f2');
});

test('renaming announces the new name through the same single region', () => {
  const h = harness();
  h.api.renameFile('f1');
  const input = h.tabs.querySelector('.plexiscript-file-tab-input');
  assert.ok(input, 'inline rename editor opens');
  input.value = 'renamed.js';
  input.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(h.state.files[0].name, 'renamed.js');
  assert.equal(h.live.textContent, 'Renamed file to renamed.js', 'the new name is spoken');
  assert.equal(h.tabs.querySelectorAll('[aria-live]').length, 1);
});

test('one write per action; refused closes do not announce', () => {
  const h = harness();
  let current = h.live.textContent;
  const writes = [];
  Object.defineProperty(h.live, 'textContent', {
    configurable: true,
    get() { return current; },
    set(v) { current = String(v); writes.push(current); },
  });
  h.api.deleteFile('f2');
  assert.equal(writes.length, 1);
  assert.equal(writes[0], 'Closed b.js');
  h.api.deleteFile('f1');
  assert.equal(writes.length, 2);
  assert.equal(writes[1], 'Closed a.js');
  h.api.deleteFile('f3');
  assert.equal(writes.length, 2, 'closing the last file is refused and does not announce');
  h.api.renameFile('f3');
  const input = h.tabs.querySelector('.plexiscript-file-tab-input');
  input.value = 'again.js';
  input.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  assert.equal(writes.length, 3, 'rename writes exactly once');
  assert.equal(writes[2], 'Renamed file to again.js');
});
