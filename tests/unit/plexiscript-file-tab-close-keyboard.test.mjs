// PlexiScript file tabs: the Close control is a native <button> inside the
// focusable role=tab host. Enter/Space keydowns on that button bubble to the
// host's activation handler, which calls preventDefault() and therefore kills
// the button's native click: keyboard users could focus Close but never use
// it. These scalar tests assert the host ignores keys aimed at its child and
// that direct tab activation is unchanged. No happy-dom / DOM deep-diff.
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
    var self = this;
    this.classList = {
      add: function () { var a = Array.prototype.slice.call(arguments); a.forEach(function (n) { if (!self._classes().includes(n)) self._className = (self._className + ' ' + n).trim(); }); },
      remove: function () { var a = Array.prototype.slice.call(arguments); self._className = self._classes().filter(function (n) { return !a.includes(n); }).join(' '); },
      contains: function (n) { return self._classes().includes(n); },
      toggle: function (n, force) { var has = self._classes().includes(n); var want = force === undefined ? !has : !!force; if (want) this.add(n); else this.remove(n); return want; },
    };
  }
  _classes() { return this._className.split(/\s+/).filter(Boolean); }
  get className() { return this._className; }
  set className(v) { this._className = String(v); }
  get textContent() { return this._text + this.children.map(function (c) { return c.textContent; }).join(''); }
  set textContent(v) { this.children.forEach(function (c) { c.parentNode = null; }); this.children = []; this._text = String(v); }
  get innerHTML() { return this._text; }
  set innerHTML(v) { if (String(v) === '') { this.children.forEach(function (c) { c.parentNode = null; }); this.children = []; this._text = ''; } }
  setAttribute(n, v) { this.attrs.set(String(n), String(v)); if (n === 'id') this.id = String(v); if (n === 'data-file-id') this.dataset.fileId = String(v); }
  getAttribute(n) { var v = this.attrs.get(String(n)); return v === undefined ? null : v; }
  removeAttribute(n) { this.attrs.delete(String(n)); }
  hasAttribute(n) { return this.attrs.has(String(n)); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) { var i = this.children.indexOf(ref); c.parentNode = this; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  replaceWith(node) { var p = this.parentNode; if (!p) return; var i = p.children.indexOf(this); if (i < 0) return; node.parentNode = p; p.children[i] = node; this.parentNode = null; }
  remove() { var p = this.parentNode; if (!p) return; var i = p.children.indexOf(this); if (i >= 0) p.children.splice(i, 1); this.parentNode = null; }
  contains(node) { return node === this || this.children.some(function (c) { return c.contains(node); }); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  removeEventListener(type, fn) { var a = this.listeners.get(type) || []; var i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); }
  dispatch(type, ev) {
    ev = ev || {};
    ev.target = this;
    var node = this;
    while (node) {
      (node.listeners.get(type) || []).slice().forEach(function (fn) { fn(ev); });
      if (ev.__stopped) break;
      node = node.parentNode;
    }
  }
  focus() { doc.activeElement = this; }
  select() {}
  get childElementCount() { return this.children.length; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    var out = [];
    var selectors = String(sel).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var walk = function (node) {
      node.children.forEach(function (c) {
        if (selectors.some(function (s) { return matches(c, s); })) out.push(c);
        walk(c);
      });
    };
    walk(this);
    return out;
  }
}
function matches(el, sel) {
  var m;
  if ((m = /^\[([^\]=]+)=["']([^"']*)["']\]$/.exec(sel))) return el.getAttribute(m[1]) === m[2];
  if ((m = /^\[([^\]]+)\]$/.exec(sel))) return el.hasAttribute(m[1]);
  if (sel.startsWith('.')) return sel.slice(1).split('.').every(function (c) { return el.classList.contains(c); });
  if (sel.startsWith('#')) return el.id === sel.slice(1);
  return el.tagName === sel.toUpperCase();
}

var doc = {
  body: new El('body'),
  documentElement: new El('html'),
  activeElement: null,
  createElement: function (tag) { return new El(tag); },
  getElementById: function () { return null; },
  contains: function (node) { return doc.body.contains(node); },
};
globalThis.document = doc;
globalThis.window = {
  location: { origin: 'https://example.test', href: 'https://example.test/', protocol: 'https:' },
  localStorage: { getItem() {}, setItem() {}, removeItem() {} },
  navigator: { userAgent: 'node' },
  showToast() {},
};
Object.defineProperty(globalThis, 'navigator', { value: globalThis.window.navigator, configurable: true });

var createProjectFiles = (await import('../../src/js/plexiscript/project-files.js')).createProjectFiles;

function harness() {
  var tabs = new El('div');
  tabs.id = 'ps-file-tabs';
  doc.body.appendChild(tabs);
  var state = {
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
  var ctx = {
    MODAL_ID: 'ps',
    state: state,
    $: function (id) { return id === 'ps-file-tabs' ? tabs : null; },
    detectLanguage: function () { return 'javascript'; },
    updateCursorPosition() {},
    syncContentBaseline() {},
    updateStatusBar() {},
  };
  var api = createProjectFiles(ctx);
  api.renderFileTabs();
  return { api: api, state: state, tabs: tabs, live: tabs.querySelector('.plexiscript-file-tab-announcer') };
}
function tabFor(h, id) { return h.tabs.querySelector('[data-file-id="' + id + '"]'); }
function keyEvent(key) {
  return {
    key: key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.__stopped = true; },
  };
}

test('Enter on a file-tab Close button is not swallowed by the tab host', () => {
  var h = harness();
  var closeBtn = tabFor(h, 'f2').querySelector('.plexiscript-file-tab-close');
  assert.ok(closeBtn, 'the tab exposes a close button');
  var ev = keyEvent('Enter');
  closeBtn.dispatch('keydown', ev);
  assert.equal(ev.defaultPrevented, false, 'the native button activation is not cancelled');
  assert.equal(h.state.activeFileId, 'f1', 'a child keydown must not activate the tab');

  // The browser's default action for Enter on a <button> is a click.
  closeBtn.dispatch('click', {});
  assert.equal(h.state.files.map(function (f) { return f.id; }).join(','), 'f1,f3', 'Close actually removes the file');
  assert.equal(h.live && h.live.textContent, 'Closed b.js', 'the close is announced');
  assert.equal(doc.activeElement && doc.activeElement.dataset.fileId, 'f1', 'focus lands on the active tab');
});

test('Space on a file-tab Close button closes the file too', () => {
  var h = harness();
  var closeBtn = tabFor(h, 'f3').querySelector('.plexiscript-file-tab-close');
  var ev = keyEvent(' ');
  closeBtn.dispatch('keydown', ev);
  assert.equal(ev.defaultPrevented, false, 'the Space default action survives');
  assert.equal(h.state.activeFileId, 'f1');
  closeBtn.dispatch('click', {});
  assert.equal(h.state.files.map(function (f) { return f.id; }).join(','), 'f1,f2');
});

test('Enter on the tab host itself still activates the file', () => {
  var h = harness();
  var ev = keyEvent('Enter');
  tabFor(h, 'f2').dispatch('keydown', ev);
  assert.equal(ev.defaultPrevented, true, 'direct tab activation is unchanged');
  assert.equal(h.state.activeFileId, 'f2', 'the focused file opens');
  assert.equal(doc.activeElement && doc.activeElement.dataset.fileId, 'f2', 'focus follows the new tab node');
});
