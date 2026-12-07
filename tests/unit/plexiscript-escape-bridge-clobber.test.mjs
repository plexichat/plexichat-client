// Regression: Plexiscript's status bar interpolated the server-controlled
// artifact title (and language) into innerHTML through a local escaper that
// preferred the mutable `window.escapeHtml` bridge. That bridge is a plain
// writable global installed by ui/index.js; a page script, DOM-clobbering
// gadget or load-order race can replace it with an identity function, which
// turns an artifact title into a stored-XSS sink. The escaper now calls the
// static `escapeHtml` from ui/sanitize.js, so the bridge is never consulted.
//
// The tests are non-vacuous: they first prove the bridge really is clobbered
// (or absent), then render a payload title and assert no live markup appears.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'acorn';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);
const TARGET = 'src/js/plexiscript.js';
const PAYLOAD = '<img src=x onerror="globalThis.__pwned=1">';

// A real origin is required by several modules imported transitively.
const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
for (const key of ['HTMLElement', 'Element', 'Node', 'Event', 'CustomEvent',
  'MutationObserver', 'DOMParser', 'CSS']) {
  if (window[key] && !(key in globalThis)) globalThis[key] = window[key];
}

const { PlexiscriptManager } = await import('../../src/js/plexiscript.js');

function renderTitle() {
  PlexiscriptManager.open({ id: 'artifact-xss-probe', title: PAYLOAD, content: '' });
  const status = document.querySelector('.plexiscript-statusbar');
  assert.ok(status, 'status bar rendered');
  return status;
}

test('clobbered window.escapeHtml cannot turn the artifact title into markup', () => {
  window.escapeHtml = (value) => String(value ?? '');
  assert.equal(window.escapeHtml(PAYLOAD), PAYLOAD, 'bridge is clobbered (non-vacuous)');

  const status = renderTitle();
  assert.doesNotMatch(status.innerHTML, /<img/i, 'no image element from the payload');
  assert.match(status.innerHTML, /&lt;img/, 'payload is entity-escaped');
  assert.equal(Boolean(status.querySelector('img')), false, 'no <img> node was created');
  assert.equal(Boolean(document.querySelector('[onerror]')), false, 'no event-handler attribute');
  assert.equal(globalThis.__pwned, undefined);
});

test('rendering does not depend on the bridge being present', () => {
  delete window.escapeHtml;
  assert.equal(typeof window.escapeHtml, 'undefined', 'bridge is absent (non-vacuous)');

  const status = renderTitle();
  assert.doesNotMatch(status.innerHTML, /<img/i, 'no image element from the payload');
  assert.match(status.innerHTML, /&lt;img/, 'payload is entity-escaped');
  assert.equal(Boolean(status.querySelector('img')), false, 'no <img> node was created');
  assert.equal(globalThis.__pwned, undefined);
});

test('plexiscript.js has no remaining mutable escape-bridge reads', () => {
  const source = fs.readFileSync(new URL(TARGET, CLIENT), 'utf8');
  const ast = parse(source, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });

  const reads = [];
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'MemberExpression' && !node.computed
      && node.property.type === 'Identifier'
      && ['escapeHtml', 'escapeAttribute', 'sanitizeUrl'].includes(node.property.name)
      && node.object.type === 'Identifier'
      && ['window', 'globalThis'].includes(node.object.name)) {
      reads.push(`${node.object.name}.${node.property.name}`);
    }
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) stack.push(...value);
      else if (value && typeof value === 'object') stack.push(value);
    }
  }
  assert.deepEqual(reads, [], `no window/globalThis escape-bridge reads allowed in ${TARGET}`);
});
