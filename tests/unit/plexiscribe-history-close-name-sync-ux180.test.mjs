// UX-180: the PlexiScribe revision-history panel's icon-only close button had
// an accessible name ("Close version history") that diverged from its visible
// hover title ("Close"). Screen-reader and mouse users got different names.
// Plain DOM stubs; scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistoryUi } from '../../src/js/plexiscribe/history-ui.js';

class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = new Map();
    this.parentNode = null;
    this.className = '';
    this.id = '';
    this.title = '';
    this.textContent = '';
    this.innerHTML = '';
    this.type = '';
    this.placeholder = '';
    this.value = '';
    this.listeners = Object.create(null);
    const self = this;
    this.classList = {
      add(c) { if (!self._classes().includes(c)) self.className = (self.className + ' ' + c).trim(); },
      remove(c) { self.className = self._classes().filter((x) => x !== c).join(' '); },
      contains(c) { return self._classes().includes(c); },
      toggle(c, force) {
        const on = force === undefined ? !self._classes().includes(c) : Boolean(force);
        if (on) self.classList.add(c); else self.classList.remove(c);
        return on;
      },
    };
  }
  _classes() { return String(this.className).split(/\s+/).filter(Boolean); }
  setAttribute(n, v) { this.attrs.set(String(n), String(v)); }
  getAttribute(n) { return this.attrs.has(String(n)) ? this.attrs.get(String(n)) : null; }
  hasAttribute(n) { return this.attrs.has(String(n)); }
  appendChild(c) {
    // Mounting a DocumentFragment adopts its children, exactly as the DOM does:
    // the fragment itself never becomes a child of the target.
    if (c && c.fragment) {
      for (const child of [...c.children]) this.appendChild(child);
      c.children.length = 0;
      return c;
    }
    c.parentNode = this; this.children.push(c); return c;
  }
  append(...cs) { for (const c of cs) this.appendChild(c); }
  replaceChildren(...cs) {
    for (const c of [...this.children]) this.removeChild(c);
    for (const c of cs) this.appendChild(c);
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  addEventListener(t, fn) { (this.listeners[t] || (this.listeners[t] = [])).push(fn); }
  focus() { this.focused = true; }
}

function render() {
  const body = new El('body');
  globalThis.document = {
    body,
    createElement(tag) { return new El(tag); },
    createDocumentFragment() {
      const fragment = new El('#fragment');
      fragment.fragment = true;
      return fragment;
    },
    getElementById(id) {
      function walk(el) {
        for (const c of el.children) {
          if (c.id === id) return c;
          const found = walk(c);
          if (found) return found;
        }
        return null;
      }
      return walk(body);
    },
  };
  globalThis.window = {};
  const ui = createHistoryUi({ state: {}, restoreDocument() {} });
  const panel = ui.renderHistoryPanel([]);
  return { closeBtn: panel.children[0].children[1] };
}

test('history close button stays icon-only with a bare glyph', () => {
  const { closeBtn } = render();
  assert.equal(closeBtn.tagName, 'BUTTON');
  assert.equal(closeBtn.textContent, '');
  assert.match(closeBtn.innerHTML, /ph ph-x/);
});

test('history close accessible name matches its visible hover title', () => {
  const { closeBtn } = render();
  const name = closeBtn.getAttribute('aria-label');
  assert.equal(name, 'Close version history');
  assert.equal(closeBtn.title, name, 'tooltip uses the same concrete action name');
});
