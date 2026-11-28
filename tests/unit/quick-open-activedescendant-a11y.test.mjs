// Regression: the PlexiScript Quick Open palette (v1) painted a `.active`
// row as arrow keys moved, but the focused input never exposed which option
// was active via aria-activedescendant (and the rows had no ids to point at).
// Keyboard / screen-reader users could not perceive the highlighted option.
// This pins the attribute on the controlling input. Plain DOM stubs and
// scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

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
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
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

const { createQuickOpen } = await import('../../src/js/plexiscript/quick-open.js');

const key = (name) => ({ key: name, preventDefault() {}, stopPropagation() {} });

function bootstrap(files) {
  const doc = makeDocument();
  globalThis.document = doc;
  globalThis.window = { document: doc };
  const switched = [];
  const qo = createQuickOpen({
    state: { files },
    switchActiveFile: (id) => switched.push(id),
  });
  qo.openQuickOpen();
  const input = doc.querySelector('.plexiscript-quick-open-input');
  return {
    qo,
    input,
    rows: () => doc.querySelectorAll('.plexiscript-quick-open-row'),
    switched,
  };
}

test('the visually active option is mirrored to aria-activedescendant on the input', () => {
  const { qo, input, rows } = bootstrap([
    { id: 'a', name: 'alpha.js' },
    { id: 'b', name: 'beta.js' },
    { id: 'c', name: 'gamma.js' },
  ]);
  const initial = rows();
  assert.equal(initial.length, 3, 'all files rendered as rows');
  for (const row of initial) {
    assert.ok(row.id, 'each row has a stable id');
    assert.equal(row.getAttribute('role'), 'option');
  }
  assert.equal(input.getAttribute('role'), 'combobox');
  assert.equal(input.getAttribute('aria-controls'), 'plexiscript-quick-open-list');

  assert.ok(initial[0].classList.contains('active'), 'first row is visually active');
  assert.equal(input.getAttribute('aria-activedescendant'), initial[0].id,
    'aria-activedescendant points at the visually active row');
  assert.equal(initial[0].getAttribute('aria-selected'), 'true');

  qo.onQuickOpenKeydown(key('ArrowDown'));
  assert.ok(rows()[1].classList.contains('active'), 'highlight moved down');
  assert.equal(input.getAttribute('aria-activedescendant'), rows()[1].id,
    'aria-activedescendant follows the arrow-key highlight');
  assert.equal(rows()[0].getAttribute('aria-selected'), 'false');
  assert.equal(rows()[1].getAttribute('aria-selected'), 'true');

  qo.setActive(2);
  assert.equal(input.getAttribute('aria-activedescendant'), rows()[2].id,
    'aria-activedescendant tracks repeated programmatic moves');

  qo.onQuickOpenKeydown(key('ArrowDown'));
  assert.equal(input.getAttribute('aria-activedescendant'), rows()[0].id,
    'wrapping keeps the attribute in sync with the visual highlight');
  qo.closeQuickOpen();
});

test('an empty result list clears any stale active descendant', () => {
  const { qo, input } = bootstrap([{ id: 'a', name: 'alpha.js' }]);
  assert.ok(input.getAttribute('aria-activedescendant'), 'a result is active before filtering');
  qo.renderResults('zzzz-no-match');
  assert.equal(input.hasAttribute('aria-activedescendant'), false,
    'no stale option is announced when nothing matches');
  qo.closeQuickOpen();
});
