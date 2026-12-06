// UX-100 regression: PlexiScribe page header/footer regions are revealed and
// concealed by renderHeaderFooter(), but their aria-hidden stamp was written
// only once at creation. A document that gained a header showed text that
// assistive tech still treated as hidden; clearing it left a stale stamp.
// Plain stubs only - scalar/attribute assertions, no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { setPageRegionHidden } from '../../src/js/plexiscribe/header-footer-aria.js';

function stubNode() {
  const classes = new Set();
  const attrs = new Map();
  const node = {
    className: '',
    textContent: '',
    classList: {
      toggle(name, force) {
        const on = force === undefined ? !classes.has(name) : Boolean(force);
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
      contains(name) { return classes.has(name); },
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    appendChild(child) { node.children = node.children || []; node.children.push(child); return child; },
  };
  return node;
}

test('setPageRegionHidden paints both the CSS hidden class and aria-hidden', () => {
  const region = stubNode();
  assert.equal(setPageRegionHidden(region, true), 'true');
  assert.equal(region.classList.contains('hidden'), true);
  assert.equal(region.getAttribute('aria-hidden'), 'true');

  assert.equal(setPageRegionHidden(region, false), null);
  assert.equal(region.classList.contains('hidden'), false);
  assert.equal(region.getAttribute('aria-hidden'), null,
    'shown region must not keep aria-hidden=true');

  assert.equal(setPageRegionHidden(region, true), 'true');
  assert.equal(region.classList.contains('hidden'), true);
  assert.equal(region.getAttribute('aria-hidden'), 'true',
    're-hidden region is stamped again');
});

// Exercise the real renderHeaderFooter paint path with plain stubs (no DOM lib).
const byId = new Map();
globalThis.document = {
  querySelector: () => container,
  getElementById: (id) => byId.get(id) || null,
  createElement: (tag) => {
    const node = stubNode();
    node.tag = tag;
    Object.defineProperty(node, 'id', {
      configurable: true,
      get() { return node._id; },
      set(v) { node._id = v; byId.set(v, node); },
    });
    node.appendChild = (child) => { node.children = node.children || []; node.children.push(child); return child; };
    return node;
  },
};
const container = stubNode();
const ctx = {
  MODAL_ID: 'doc',
  state: { headerText: '', footerText: '', currentPage: 1, pageCount: 1 },
  $: (id) => byId.get(id) || null,
};
const { createAnnotations } = await import('../../src/js/plexiscribe/annotations.js');
const annotations = createAnnotations(ctx);
annotations.ensureHeaderFooterEls(container);
const header = byId.get('doc-header');
const footer = byId.get('doc-footer');

test('renderHeaderFooter stops stamping a visible header as aria-hidden', () => {
  assert.equal(header.classList.contains('hidden'), true);
  assert.equal(header.getAttribute('aria-hidden'), 'true');

  ctx.state.headerText = 'Confidential - Acme';
  annotations.renderHeaderFooter();
  assert.equal(header.classList.contains('hidden'), false, 'header is shown');
  assert.equal(header.getAttribute('aria-hidden'), null,
    'visible header must be exposed to assistive tech');
  assert.equal(header.textContent, 'Confidential - Acme');

  ctx.state.headerText = '';
  annotations.renderHeaderFooter();
  assert.equal(header.classList.contains('hidden'), true, 'header is hidden again');
  assert.equal(header.getAttribute('aria-hidden'), 'true',
    'hidden header is stamped aria-hidden again');
});

test('renderHeaderFooter keeps footer visibility and aria-hidden in lockstep', () => {
  ctx.state.footerText = 'Page footer';
  annotations.renderHeaderFooter();
  assert.equal(footer.classList.contains('hidden'), false);
  assert.equal(footer.getAttribute('aria-hidden'), null,
    'visible footer must not stay aria-hidden');

  ctx.state.footerText = '';
  annotations.renderHeaderFooter();
  assert.equal(footer.classList.contains('hidden'), true);
  assert.equal(footer.getAttribute('aria-hidden'), 'true');
});
