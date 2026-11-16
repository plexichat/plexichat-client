import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findCallSite,
  isInCall,
  renderSignature,
  formatSignatureLine,
} from '../../src/js/plexiscript/param-hints.js';
import { wordAt, hoverDocs, signatureHelp } from '../../src/js/plexiscript/docs.js';
import { suggestCompletions, expandSnippet } from '../../src/js/plexiscript/intellisense.js';

// ---- param-hints.js ----

test('findCallSite detects the enclosing call and active argument', () => {
  const src = 'const r = xs.map(fn, 1);';
  const site = findCallSite(src, src.indexOf('1') + 1);
  assert.equal(site.callee, 'xs.map');
  assert.equal(site.argIndex, 1);
  assert.equal(site.partial, '1');
});

test('findCallSite supports dotted callees and the first argument', () => {
  const src = 'JSON.stringify(obj, null, 2)';
  const site = findCallSite(src, src.indexOf('obj') + 3);
  assert.equal(site.callee, 'JSON.stringify');
  assert.equal(site.argIndex, 0);
  assert.equal(site.partial, 'obj');
});

test('findCallSite handles nested calls with the innermost callee', () => {
  const src = 'console.log(xs.map(fn))';
  const site = findCallSite(src, src.indexOf('fn') + 2);
  assert.equal(site.callee, 'xs.map');
  assert.equal(site.argIndex, 0);
});

test('findCallSite ignores parentheses inside strings', () => {
  const src = 'console.log("(not a call)")';
  const site = findCallSite(src, src.indexOf('(not') + 4);
  assert.equal(site.callee, 'console.log');
});

test('isInCall is false outside any call and at end of a complete expression', () => {
  assert.equal(isInCall('const x = 1;', 12), false);
  assert.equal(isInCall('f()', 3), false);
  assert.equal(isInCall('f(', 2), true);
});

test('renderSignature marks the active parameter and formats a hint line', () => {
  const help = signatureHelp('javascript', 'map');
  const view = renderSignature(help, 1);
  assert.equal(view.params[0].active, false);
  assert.equal(view.params[1].active, true);
  assert.match(formatSignatureLine(view), /index/);
  assert.equal(renderSignature(null, 0), null);
});

// ---- docs + completion keyboard-acceptance inputs ----

test('wordAt locates the identifier for hover docs', () => {
  const text = 'xs.map(fn);';
  const at = wordAt(text, text.indexOf('map') + 1);
  assert.equal(at.word, 'map');
  assert.match(hoverDocs('javascript', at.word).doc, /new array/);
  assert.equal(wordAt('xs + map', 3), null, 'a space is not part of an identifier');
});

test('suggestCompletions and expandSnippet provide keyboard-acceptable entries', () => {
  const suggestions = suggestCompletions('javascript', 'f', 5);
  assert.ok(suggestions.length > 0);
  assert.ok(suggestions.some((s) => s.label === 'function'));
  const expanded = expandSnippet('function ${1:name}(${2}) {\n  ${3}\n}');
  assert.match(expanded.text, /function name\(\)/);
  assert.ok(expanded.stops.length >= 1);
});
