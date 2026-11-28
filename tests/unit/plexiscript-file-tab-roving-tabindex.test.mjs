// UX-102: plain-stub node test - PlexiScript file tabs keep exactly one Tab stop.
// No happy-dom, no DOM deep-diff; assertions are scalar/attribute values only.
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
  // Reflect the property to the attribute, as the platform does, so attribute
  // assertions observe roving tabindex writes made via el.tabIndex.
  get tabIndex() { const v = this.attrs.get('tabindex'); return v === undefined ? -1 : Number(v); }
  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }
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
  showToast() {},
};
Object.defineProperty(globalThis, 'navigator', { value: globalThis.window.navigator, configurable: true });

const { createProjectFiles } = await import('../../src/js/plexiscript/project-files.js');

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
  return { api, state, tabs };
}

function tabStops(tabs) {
  return tabs.querySelectorAll('.plexiscript-file-tab')
    .filter((node) => node.getAttribute('tabindex') === '0')
    .map((node) => node.dataset.fileId)
    .join(',');
}
function tabIndices(tabs) {
  return tabs.querySelectorAll('.plexiscript-file-tab')
    .map((node) => node.tabIndex)
    .join(',');
}

test('initial render keeps one Tab stop, on the active file tab', () => {
  const h = harness();
  const stops = tabStops(h.tabs);
  const indices = tabIndices(h.tabs);
  assert.equal(h.tabs.querySelectorAll('[role="tab"]').length, 3);
  assert.equal(stops, 'f1', 'only the active tab is in the tab order');
  assert.equal(indices, '0,-1,-1', 'every other tab is removed from the tab order');
});

test('closing the active tab re-renders with one stop on the successor', () => {
  const h = harness();
  h.api.deleteFile('f1');
  const stops = tabStops(h.tabs);
  const indices = tabIndices(h.tabs);
  assert.equal(h.state.activeFileId, 'f2');
  assert.equal(stops, 'f2', 'the re-rendered active tab is the single Tab stop');
  assert.equal(indices, '0,-1', 'no stale second Tab stop survives the re-render');
});

test('pointer switch keeps the single stop on the newly active tab', () => {
  const h = harness();
  const tab = h.tabs.querySelector('[data-file-id="f3"]');
  const label = tab.querySelector('.plexiscript-file-tab-label');
  label.dispatch('click', {});
  const stops = tabStops(h.tabs);
  const indices = tabIndices(h.tabs);
  assert.equal(h.state.activeFileId, 'f3');
  assert.equal(stops, 'f3');
  assert.equal(indices, '-1,-1,0', 'exactly one zero after the re-render');
});

test('keyboard activation keeps the single stop after the tab nodes are replaced', () => {
  const h = harness();
  const before = h.tabs.querySelector('[data-file-id="f2"]');
  before.dispatch('keydown', { key: 'Enter', preventDefault() {}, stopPropagation() {} });
  const stops = tabStops(h.tabs);
  const indices = tabIndices(h.tabs);
  assert.equal(h.state.activeFileId, 'f2');
  assert.equal(stops, 'f2', 'the activated tab owns the only Tab stop');
  assert.equal(indices, '-1,0,-1');
});
