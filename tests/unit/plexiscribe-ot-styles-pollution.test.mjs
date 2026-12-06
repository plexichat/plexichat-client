/**
 * PlexiScribe OT style maps must not be reparented by remote `__proto__` keys.
 *
 * PlexiScribe artifacts are remote JSON. `JSON.parse` keeps `__proto__`,
 * `constructor` and `prototype` as ordinary *own* keys, so the old
 * `Object.assign({}, block.styles)` copies used by cloneDoc / cloneOp /
 * set_style / diffBlocks invoked the inherited `__proto__` setter and replaced
 * the copy's prototype with an attacker object. Reads such as
 * `block.styles.color` (editor.js) and `block.styles.alt` (export.js) then fell
 * through to that object, yielding style values that never passed the
 * allowlist, while `Object.keys()` (diff.js) could not see them at all.
 *
 * Every detector below is exercised against a synthetic raw `Object.assign`
 * copy first, so a drifted "always passes" assertion cannot hide the bug.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyOp,
  cloneDoc,
  cloneOp,
  diffBlocks,
  normalizeBlocks,
} from '../../src/js/plexiscribe/ot/index.js';
import { safeCloneObject, safeObjectAssign } from '../../src/js/plexiscribe/ot/safe-copy.js';

const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

function evilStyles() {
  return JSON.parse(
    '{"__proto__":{"polluted":"YES","color":"red","alt":"INJECTED"},"constructor":{"x":1},"prototype":{"y":2},"fontSize":12}',
  );
}

function docWith(styles) {
  return { blocks: normalizeBlocks([{ id: 'b1', type: 'paragraph', content: 'x', styles }]) };
}

test('fixture guard: raw Object.assign really is reparented by the payload', () => {
  const evil = evilStyles();
  const raw = Object.assign({}, evil);
  assert.equal(raw.polluted, 'YES', 'fixture no longer demonstrates the vulnerability');
  assert.notEqual(Object.getPrototypeOf(raw), Object.prototype);
  // The safe helper must not merely pass vacuously.
  const safe = safeCloneObject(evil);
  assert.equal(Object.getPrototypeOf(safe), Object.prototype);
  assert.equal(safe.polluted, undefined);
  assert.equal(safe.color, undefined);
  assert.equal(safe.alt, undefined);
  assert.equal(safe.fontSize, 12, 'legitimate style keys must be preserved');
});

test('normalizeBlocks and cloneDoc drop prototype-dangerous style keys', () => {
  const doc = docWith(evilStyles());
  const normalized = doc.blocks[0].styles;
  assert.equal(Object.getPrototypeOf(normalized), Object.prototype);
  assert.equal(normalized.polluted, undefined);
  assert.equal(normalized.fontSize, 12);

  const cloned = cloneDoc(doc).blocks[0].styles;
  assert.equal(Object.getPrototypeOf(cloned), Object.prototype);
  for (const key of UNSAFE) assert.equal(Object.hasOwn(cloned, key), false);
  assert.equal(cloned.polluted, undefined);
  assert.equal(cloned.color, undefined);
  assert.equal(cloned.alt, undefined);
  assert.equal(cloned.fontSize, 12);
});

test('set_style op cannot reparent block styles or inject inherited keys', () => {
  const doc = { blocks: [{ id: 'b1', type: 'paragraph', content: 'x', styles: {} }] };
  applyOp(doc, { op_type: 'set_style', block_id: 'b1', styles: evilStyles() });
  const styles = doc.blocks[0].styles;
  assert.equal(Object.getPrototypeOf(styles), Object.prototype);
  for (const key of UNSAFE) assert.equal(Object.hasOwn(styles, key), false);
  assert.equal(styles.polluted, undefined);
  assert.equal(styles.color, undefined);
  assert.equal(styles.fontSize, 12);
  assert.equal(({}).polluted, undefined, 'Object.prototype must stay untouched');
});

test('cloneOp cannot be reparented by an op-level __proto__ key', () => {
  const op = JSON.parse(
    '{"__proto__":{"evil":true},"op_type":"set_style","block_id":"b1","styles":{"__proto__":{"color":"red"},"fontSize":9}}',
  );
  const cloned = cloneOp(op);
  assert.equal(Object.getPrototypeOf(cloned), Object.prototype);
  assert.equal(cloned.evil, undefined);
  assert.equal(Object.getPrototypeOf(cloned.styles), Object.prototype);
  assert.equal(cloned.styles.color, undefined);
  assert.equal(cloned.styles.fontSize, 9);
});

test('diffBlocks emits style ops with prototype-clean style maps', () => {
  const evil = evilStyles();
  const ops = diffBlocks(
    [{ id: 'b1', type: 'paragraph', content: 'x', styles: {} }],
    [{ id: 'b1', type: 'paragraph', content: 'x', styles: evil }],
  );
  const setStyle = ops.find((op) => op.op_type === 'set_style');
  assert.ok(setStyle, 'expected a set_style op');
  assert.equal(Object.getPrototypeOf(setStyle.styles), Object.prototype);
  for (const key of UNSAFE) assert.equal(Object.hasOwn(setStyle.styles, key), false);
  assert.equal(setStyle.styles.polluted, undefined);
  assert.equal(setStyle.styles.fontSize, 12);
});

test('safeObjectAssign merges sources without invoking setters', () => {
  const base = safeCloneObject({ a: 1 });
  const merged = safeObjectAssign(base, evilStyles(), { b: 2 });
  assert.equal(Object.getPrototypeOf(merged), Object.prototype);
  assert.equal(merged.a, 1);
  assert.equal(merged.b, 2);
  assert.equal(merged.fontSize, 12);
  assert.equal(merged.polluted, undefined);
  assert.equal(UNSAFE.has('__proto__'), true); // guard: denylist is populated
  assert.equal(merged.__proto__ === Object.prototype, true);
});
