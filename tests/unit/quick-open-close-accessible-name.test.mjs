// Regression: the v1 PlexiScript Quick Open palette (quick-open.js) rendered
// an icon-only × close button whose accessible name came solely from a native
// title. Its sibling palette (quick-open-palette.js) already gives the same
// control an explicit aria-label. Plain DOM stubs; scalar/attribute assertions
// only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuickOpen } from '../../src/js/plexiscript/quick-open.js';

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this._class = '';
    this.textContent = '';
    this.title = '';
    this.id = '';
    this.type = '';
    this.value = '';
    this.parentNode = null;
    this.listeners = Object.create(null);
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
  focus() {}
  scrollIntoView() {}
  _walk(out) { for (const c of this.children) { out.push(c); c._walk(out); } }
  querySelectorAll(sel) {
    const out = [];
    this._walk(out);
    if (sel.startsWith('.')) {
      const cls = sel.slice(1);
      return out.filter((el) => el._classes().includes(cls));
    }
    const m = /^([A-Za-z]+)(?:\.(.+))?$/.exec(sel);
    if (!m) return [];
    const tag = m[1].toUpperCase();
    const cls = m[2];
    return out.filter((el) => el.tagName === tag && (!cls || el._classes().includes(cls)));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function bootstrap() {
  const doc = {
    body: new El('body'),
    activeElement: null,
    createElement(tag) { return new El(tag); },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
  };
  globalThis.document = doc;
  const qo = createQuickOpen({
    state: { files: [{ id: 'a', name: 'alpha.js' }] },
    switchActiveFile() {},
  });
  qo.openQuickOpen();
  const panel = doc.body.querySelector('.plexiscript-quick-open');
  return {
    panel,
    closeBtn: panel.querySelector('.icon-btn'),
    input: panel.querySelector('.plexiscript-quick-open-input'),
  };
}

test('Quick Open close button stays icon-only with a bare glyph', () => {
  const { closeBtn } = bootstrap();
  assert.equal(closeBtn.tagName, 'BUTTON');
  assert.equal(closeBtn.textContent, '\u00d7', 'glyph only, no visible text label');
  assert.equal(closeBtn.children.length, 0, 'no visually-hidden text element');
});

test('Quick Open close button exposes a concrete accessible name', () => {
  const { closeBtn } = bootstrap();
  assert.equal(closeBtn.getAttribute('aria-label'), 'Close quick open');
});

test('Quick Open close keeps its hover title', () => {
  const { closeBtn } = bootstrap();
  assert.equal(closeBtn.title, 'Close (Esc)', 'title retained for hover tooltip');
});
