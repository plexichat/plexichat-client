// Scalar regression for the API-barrel base-discovery hoist in
// src/js/api/index.js. The candidate filter used to rebuild two constant
// arrays on every item and trimmed each candidate twice. The guard tables are
// now module-level constants and trim() runs once per candidate. This file
// checks only source shape and scalar predicate outcomes -- no DOM, no
// deep diffs, no happy-dom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../src/js/api/index.js', import.meta.url), 'utf8');
const count = (haystack, needle) => haystack.split(needle).length - 1;

function extract() {
  const cb = source.match(/const initialApiUrl = candidates\.find\(([\s\S]*?\n\s{2,}\})\)/);
  assert.ok(cb, 'the base-candidate find callback must be present in the barrel');
  const decl = source.match(
    /const NULLISH_URL_TOKENS = \[[^\n]*\];\nconst SERVER_URL_PROTOCOLS = \[[^\n]*\];/);
  assert.ok(decl, 'both guard tables must be declared as adjacent module constants');
  return { callback: cb[1], decl: decl[0] };
}

function buildPredicate() {
  const { callback, decl } = extract();
  // Evaluate the real predicate text from the file, with the hoisted tables.
  const fn = new Function(`${decl}\nreturn ${callback.trim()};`)();
  assert.equal(typeof fn, 'function');
  return fn;
}

test('guard tables are hoisted once and not rebuilt per candidate', () => {
  assert.equal(count(source, 'const NULLISH_URL_TOKENS ='), 1,
      'the nullish table must be declared exactly once');
  assert.equal(count(source, 'const SERVER_URL_PROTOCOLS ='), 1,
      'the protocol table must be declared exactly once');
  assert.equal(count(source, "['null', 'undefined']"), 1,
      'only the hoisted declaration may hold the nullish array literal');
  assert.equal(count(source, "['http:', 'https:']"), 1,
      'only the hoisted declaration may hold the protocol array literal');

  const { callback } = extract();
  assert.equal(count(callback, '.trim()'), 1,
      'trim() must be computed once per candidate, not twice');
  assert.equal(count(callback, "['null'"), 0,
      'no per-item nullish array literal inside the callback');
  assert.equal(count(callback, "['http:'"), 0,
      'no per-item protocol array literal inside the callback');
  assert.ok(callback.includes('NULLISH_URL_TOKENS.includes'),
      'the callback must use the hoisted nullish table');
  assert.ok(callback.includes('SERVER_URL_PROTOCOLS.includes'),
      'the callback must use the hoisted protocol table');
});

test('hoisted predicate keeps the exact base-candidate decisions', () => {
  const pick = buildPredicate();
  // scalar reference: the original per-item derivation, unchanged in meaning
  const reference = (candidate) => {
    if (typeof candidate !== 'string' || !candidate.trim()) return false;
    const value = candidate.trim();
    if (['null', 'undefined'].includes(value.toLowerCase())) return false;
    try {
      const parsed = new URL(value);
      return ['http:', 'https:'].includes(parsed.protocol) && Boolean(parsed.hostname);
    } catch {
      return false;
    }
  };

  const corpus = [
    'https://api.example.com', 'http://localhost:3000', 'HTTPS://API.EXAMPLE.COM',
    '  https://api.example.com  ', 'https://api.example.com/api/v1',
    '', '   ', 'null', 'NULL', 'undefined', 'UnDeFiNeD', '/relative/path',
    'ftp://files.example.com', 'javascript:alert(1)', 'https://', 'not a url',
    null, undefined, 42, {}, true,
  ];
  for (const value of corpus) {
    assert.equal(pick(value), reference(value), `candidate: ${String(value)}`);
  }
  assert.equal(pick('https://api.example.com'), true);
  assert.equal(pick('  https://api.example.com  '), true);
  assert.equal(pick('null'), false);
  assert.equal(pick('/relative/path'), false);
  assert.equal(pick(undefined), false);
});
