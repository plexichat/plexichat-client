// UX-118: plain-stub node test. The PlexiScript file-tab tablist exposes
// role=tablist / role=tab / aria-selected but previously handled only Alt+Arrow
// (reorder) and Enter/Space (activate): plain arrows and Home/End did nothing.
// Plain arrows (wrapping) and Home/End now move focus and auto-activate, with
// aria-selected + the single roving Tab stop following the new active tab.
// Scalar/attribute assertions only - no happy-dom, no DOM deep-diff.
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
function tabFor(h, id) { return h.tabs.querySelector('[data-file-id="' + id + '"]'); }
function key(h, id, keyName, extra = {}) {
  const tab = tabFor(h, id);
  assert.ok(tab, 'tab ' + id + ' exists');
  tab.dispatch('keydown', { key: keyName, preventDefault() {}, stopPropagation() {}, ...extra });
}
function selected(h) {
  return h.tabs.querySelectorAll('[role="tab"]')
    .filter((n) => n.getAttribute('aria-selected') === 'true')
    .map((n) => n.dataset.fileId).join(',');
}
function indices(h) {
  return h.tabs.querySelectorAll('.plexiscript-file-tab').map((n) => n.tabIndex).join(',');
}

test('ArrowRight activates the next tab and syncs aria-selected + roving tabindex', () => {
  const h = harness();
  key(h, 'f1', 'ArrowRight');
  assert.equal(h.state.activeFileId, 'f2', 'ArrowRight switches the active file');
  assert.equal(selected(h), 'f2', 'aria-selected follows the new active tab');
  assert.equal(indices(h), '-1,0,-1', 'exactly one Tab stop, on f2');
  assert.equal(doc.activeElement && doc.activeElement.dataset.fileId, 'f2', 'focus follows the new tab node');
});

test('ArrowLeft activates the previous tab', () => {
  const h = harness();
  key(h, 'f1', 'End');
  key(h, 'f3', 'ArrowLeft');
  assert.equal(h.state.activeFileId, 'f2');
  assert.equal(selected(h), 'f2');
  assert.equal(indices(h), '-1,0,-1');
});

test('arrows wrap at both ends', () => {
  const h = harness();
  key(h, 'f1', 'ArrowLeft');
  assert.equal(h.state.activeFileId, 'f3', 'ArrowLeft wraps first to last');
  assert.equal(indices(h), '-1,-1,0');
  key(h, 'f3', 'ArrowRight');
  assert.equal(h.state.activeFileId, 'f1', 'ArrowRight wraps last to first');
  assert.equal(selected(h), 'f1');
});

test('ArrowDown and ArrowUp navigate the tablist too', () => {
  const h = harness();
  key(h, 'f1', 'ArrowDown');
  assert.equal(h.state.activeFileId, 'f2', 'ArrowDown moves forward');
  key(h, 'f2', 'ArrowUp');
  assert.equal(h.state.activeFileId, 'f1', 'ArrowUp moves back');
  assert.equal(selected(h), 'f1');
});

test('Home and End jump to the first and last tab', () => {
  const h = harness();
  key(h, 'f1', 'End');
  assert.equal(h.state.activeFileId, 'f3', 'End selects the last tab');
  assert.equal(selected(h), 'f3');
  assert.equal(indices(h), '-1,-1,0');
  key(h, 'f3', 'Home');
  assert.equal(h.state.activeFileId, 'f1', 'Home selects the first tab');
  assert.equal(selected(h), 'f1');
  assert.equal(indices(h), '0,-1,-1');
});

test('Alt+Arrow still reorders and does not navigate', () => {
  const h = harness();
  key(h, 'f1', 'ArrowRight', { altKey: true });
  assert.equal(h.state.files.map((f) => f.id).join(','), 'f2,f1,f3', 'Alt+ArrowRight reorders');
  assert.equal(h.state.activeFileId, 'f1', 'reorder does not change the active file');
  assert.equal(selected(h), 'f1');
});

test('only the single Tab stop drives arrow navigation', () => {
  const h = harness();
  key(h, 'f2', 'ArrowRight');
  assert.equal(h.state.activeFileId, 'f1', 'a keydown from a non-Tab-stop tab is ignored');
  assert.equal(selected(h), 'f1');
});
