/**
 * WCAG 4.1.3 regression: the PlexiBoard connection badge is a multi-node
 * polite live region (icon + label) rewritten in place on every presence
 * packet. Without aria-atomic a screen reader announces only the changed
 * fragment; sibling multi-part announcers already declare aria-atomic=true.
 * Plain object/node stubs and scalar/attribute assertions only; no DOM lib.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SOURCE_URL = new URL('../../src/js/suite/apps/plexiboard/presence.js', import.meta.url);
const {
  connectionLabel,
  renderConnectionIndicator,
  updateConnectionState,
} = await import(SOURCE_URL);

function stubNode(tag) {
  return {
    tagName: String(tag).toLowerCase(),
    children: [],
    attrs: Object.create(null),
    dataset: Object.create(null),
    className: '',
    textContent: '',
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    append(...nodes) { this.children.push(...nodes); },
    appendChild(node) { this.children.push(node); return node; },
  };
}

function bindDocument() {
  const previous = globalThis.document;
  globalThis.document = {
    createElement: (tag) => stubNode(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
  };
  return () => { globalThis.document = previous; };
}

test('connection badge announces its composed children atomically', () => {
  const restore = bindDocument();
  try {
    const badge = renderConnectionIndicator('live');
    assert.equal(badge.getAttribute('role'), 'status');
    assert.equal(badge.getAttribute('aria-live'), 'polite');
    assert.equal(badge.getAttribute('aria-atomic'), 'true', 'whole badge read, not a fragment');
    assert.equal(badge.children.length, 2, 'icon + text label are both composed');
    assert.equal(badge.dataset.connection, 'live');
  } finally {
    restore();
  }
});

test('in-place updates keep atomic semantics and normal label behavior', () => {
  const attrs = Object.create(null);
  const iconNode = { className: '' };
  const textNode = { textContent: '' };
  const badge = {
    dataset: Object.create(null),
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    querySelector(selector) { return selector === 'i' ? iconNode : null; },
    lastChild: textNode,
  };
  const root = {
    querySelector(selector) {
      return selector === '.plexiboard-connection' ? badge : null;
    },
  };

  updateConnectionState(root, 'live');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(textNode.textContent, ' Live');
  assert.equal(iconNode.className, 'ph ph-wifi-high plexiboard-connection-icon');

  updateConnectionState(root, 'offline');
  assert.equal(badge.getAttribute('aria-atomic'), 'true');
  assert.equal(textNode.textContent, ' Offline');
  assert.equal(badge.dataset.connection, 'offline');
  assert.equal(connectionLabel('offline'), 'Offline');
});

test('both the declaration and the updater carry the attribute in source', () => {
  const source = readFileSync(SOURCE_URL, 'utf8');
  assert.equal(source.split("badge.setAttribute('aria-atomic', 'true');").length - 1, 2);
  assert.ok(source.includes("badge.setAttribute('aria-live', 'polite');"));
  assert.ok(source.includes('if (badge.getAttribute?.(\'aria-atomic\') !== \'true\')'));
});
