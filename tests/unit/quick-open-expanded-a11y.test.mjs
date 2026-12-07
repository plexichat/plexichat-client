// Regression: the v1 PlexiScript Quick Open palette (quick-open.js) painted
// aria-expanded="true" on the combobox when it opened but never collapsed the
// attribute on any close path. Its sibling quick-open-palette.js keeps the
// state in sync; the v1 trigger left assistive tech announcing an open popup
// after Escape, selection or the close button. Plain DOM stubs and
// scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuickOpen, setQuickOpenExpanded } from '../../src/js/plexiscript/quick-open.js';

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this._class = '';
    this.id = '';
    this.type = '';
    this.value = '';
    this.textContent = '';
    this.title = '';
    this.parentNode = null;
    this.ownerDocument = null;
    this.listeners = Object.create(null);
    this.focusCount = 0;
    this.scrollCount = 0;
    const self = this;
    this.classList = {
      contains(c) { return self._classes().includes(c); },
      add(c) { if (!self._classes().includes(c)) self._class = (self._class + ' ' + c).trim(); },
      remove(c) { self._class = self._classes().filter((x) => x !== c).join(' '); },
      toggle(c, force) {
        const on = force === undefined ? !self._classes().includes(c) : Boolean(force);
        if (on) self.classList.add(c); else self.classList.remove(c);
        return on;
      },
    };
  }
  _classes() { return this._class.split(/\s+/).filter(Boolean); }
  get className() { return this._class; }
  set className(v) { this._class = String(v || ''); }
  set innerHTML(v) { if (v === '') this.children.length = 0; }
  get innerHTML() { return ''; }
  setAttribute(n, v) { this.attrs.set(String(n), String(v)); }
  getAttribute(n) { return this.attrs.has(String(n)) ? this.attrs.get(String(n)) : null; }
  hasAttribute(n) { return this.attrs.has(String(n)); }
  removeAttribute(n) { this.attrs.delete(String(n)); }
  addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  remove() {
    if (this.parentNode) {
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    }
  }
  focus() { this.focusCount += 1; if (this.ownerDocument) this.ownerDocument.activeElement = this; }
  scrollIntoView() { this.scrollCount += 1; }
  _walk(out) { for (const c of this.children) { out.push(c); c._walk(out); } }
  querySelectorAll(sel) {
    const out = [];
    this._walk(out);
    let test;
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      test = (el) => el._classes().includes(cls);
    } else {
      const m = /^([A-Za-z]+)(?:\.(.+))?$/.exec(sel);
      if (!m) return [];
      const tag = m[1].toUpperCase();
      const cls = m[2];
      test = (el) => el.tagName === tag && (!cls || el._classes().includes(cls));
    }
    return out.filter(test);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function makeDocument() {
  const doc = {
    body: new El('body'),
    activeElement: null,
    createElement(tag) { const el = new El(tag); el.ownerDocument = doc; return el; },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
  };
  doc.body.ownerDocument = doc;
  return doc;
}

const key = (name) => ({ key: name, preventDefault() {}, stopPropagation() {} });

function bootstrap(files) {
  const doc = makeDocument();
  globalThis.document = doc;
  globalThis.window = { document: doc };
  const qo = createQuickOpen({
    state: { files },
    switchActiveFile: () => {},
  });
  qo.openQuickOpen();
  return { qo, doc, input: doc.querySelector('.plexiscript-quick-open-input') };
}

test('setQuickOpenExpanded paints the exact ARIA state on a plain stub', () => {
  const el = { attrs: {}, setAttribute(n, v) { this.attrs[n] = String(v); } };
  assert.equal(setQuickOpenExpanded(el, true), 'true');
  assert.equal(el.attrs['aria-expanded'], 'true');
  assert.equal(setQuickOpenExpanded(el, false), 'false');
  assert.equal(el.attrs['aria-expanded'], 'false');
  assert.equal(setQuickOpenExpanded(null, true), 'true', 'missing input is tolerated');
  assert.equal(setQuickOpenExpanded(undefined, false), 'false');
});

test('open announces expanded and a list re-render keeps it expanded', () => {
  const { qo, input } = bootstrap([{ id: 'a', name: 'alpha.js' }]);
  assert.ok(input, 'combobox input rendered');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 'open state is announced');

  qo.renderResults('alpha');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 're-render does not go stale');
});

test('closeQuickOpen collapses aria-expanded and clears the active option', () => {
  const { qo, input } = bootstrap([
    { id: 'a', name: 'alpha.js' },
    { id: 'b', name: 'beta.js' },
  ]);
  assert.equal(input.getAttribute('aria-expanded'), 'true');
  qo.onQuickOpenKeydown(key('ArrowDown'));
  assert.ok(input.getAttribute('aria-activedescendant'), 'an option is active while open');

  qo.closeQuickOpen();
  assert.equal(input.getAttribute('aria-expanded'), 'false', 'close collapses the combobox');
  assert.equal(input.getAttribute('aria-activedescendant'), null, 'no stale active option');
});

test('Escape dismissal collapses aria-expanded', () => {
  const { qo, input } = bootstrap([{ id: 'a', name: 'alpha.js' }]);
  assert.equal(input.getAttribute('aria-expanded'), 'true');
  qo.onQuickOpenKeydown(key('Escape'));
  assert.equal(input.getAttribute('aria-expanded'), 'false', 'Escape keeps expanded in sync');
});
