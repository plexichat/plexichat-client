// PlexiScript reuses one find-count <span> for every search. Its visible text
// is a bare numeral, so with no role / accessible name a screen reader hears
// "3" with no idea what is counted; and because the node is retained, a name
// painted once into the markup would go stale as the user types. Every update
// path must rewrite both the text and the name. Scalar/attribute assertions
// only: no happy-dom DOM deep-diff, no DOM library at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createFindReplace } from '../../src/js/plexiscript/findreplace.js';
import { setContent } from '../../src/js/plexiscript/editor.js';

const MODAL_ID = 'ps-find-count-sync-modal';

function fakeNode(text = '') {
  return {
    textContent: text,
    value: '',
    style: {},
    _attrs: Object.create(null),
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this._attrs, k)
        ? this._attrs[k] : null;
    },
  };
}

function nameOf(node) {
  return (node.getAttribute('aria-label') || '').trim();
}

function makeApi(nodes) {
  return createFindReplace({
    MODAL_ID,
    state: { editor: { dom: {} }, filename: 'script.py', language: 'python' },
    $: (id) => nodes[id] || null,
    updateCursorPosition() {},
    onLocalContentChange() {},
  });
}

test('find-count markup declares a named status role', () => {
  const src = readFileSync(
    new URL('../../src/js/plexiscript/findreplace.js', import.meta.url),
    'utf8',
  );
  assert.match(src, /role="status" aria-label="0 matches"/,
    'initial find-count markup must carry a role and accessible name');
});

test('find-count accessible name stays in sync with its text on every update', () => {
  const count = fakeNode('0');
  const input = fakeNode();
  const replaceInput = fakeNode();
  const nodes = {
    [`${MODAL_ID}-find-count`]: count,
    [`${MODAL_ID}-find-input`]: input,
    [`${MODAL_ID}-replace-input`]: replaceInput,
  };
  const api = makeApi(nodes);

  // Two matches for "cat".
  setContent('cat dog cat');
  input.value = 'cat';
  api.findInCode(1);
  assert.equal(count.textContent, '2', 'visible count updated');
  assert.equal(nameOf(count), '2 matches', 'aria-label names the same count');

  // Narrow to one match: retained node must be renamed, not just re-texted.
  setContent('cat dog');
  api.findInCode(1);
  assert.equal(count.textContent, '1');
  assert.equal(nameOf(count), '1 match', 'singular name in sync');

  // Empty query resets both text and name.
  input.value = '';
  api.findInCode(1);
  assert.equal(count.textContent, '0');
  assert.equal(nameOf(count), '0 matches', 'reset name in sync');

  // Replace-all resets both as well.
  setContent('cat cat');
  input.value = 'cat';
  replaceInput.value = 'dog';
  api.replaceAllInCode();
  assert.equal(count.textContent, '0');
  assert.equal(nameOf(count), '0 matches', 'replace-all name in sync');
});
