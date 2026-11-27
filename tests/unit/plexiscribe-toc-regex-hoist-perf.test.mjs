import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractHeadings } from '../../src/js/plexiscribe/toc.js';

const SAMPLES = [
  '<h1>Intro</h1><p>x</p><h2>Details &amp; More</h2><h3>Sub</h3>',
  '<h1>One</h1><h1>One</h1><h6>Deep &lt;script&gt;</h6>',
  '<p>no headings here</p>',
  '<h4>A &gt; B</h4><h2>Intro</h2>',
];
// Precompute expected output before instrumenting the global RegExp constructor.
const EXPECTED = SAMPLES.map((html) => extractHeadings(html));

function countRegExpBuilds(fn) {
  const NativeRegExp = globalThis.RegExp;
  let builds = 0;
  function CountingRegExp(...args) {
    builds += 1;
    return new NativeRegExp(...args);
  }
  CountingRegExp.prototype = NativeRegExp.prototype;
  Object.setPrototypeOf(CountingRegExp, NativeRegExp);
  globalThis.RegExp = CountingRegExp;
  try {
    return { value: fn(), builds };
  } finally {
    globalThis.RegExp = NativeRegExp;
  }
}

test('TOC heading matcher is built once across many outline renders', () => {
  let total = 0;
  for (let i = 0; i < 200; i += 1) {
    const sample = SAMPLES[i % SAMPLES.length];
    const { value, builds } = countRegExpBuilds(() => extractHeadings(sample));
    assert.deepEqual(value, EXPECTED[i % SAMPLES.length]);
    total += builds;
  }
  assert.equal(total, 0, `200 renders should build zero per-call heading regexes, got ${total}`);
});

test('shared matcher resets lastIndex: repeated and interleaved renders stay identical', () => {
  const html = '<h1>Alpha</h1><h2>Beta</h2><h1>Alpha</h1>';
  const first = extractHeadings(html);
  extractHeadings('<h3>Gamma</h3>');
  const again = extractHeadings(html);
  assert.deepEqual(again, first);
  assert.deepEqual(first, extractHeadings(html));
  assert.deepEqual(first, [
    { level: 1, text: 'Alpha', id: 'alpha' },
    { level: 2, text: 'Beta', id: 'beta' },
    { level: 1, text: 'Alpha', id: 'alpha-2' },
  ]);
});

test('per-call heading RegExp construction is gone from committed source', () => {
  const src = readFileSync(new URL('../../src/js/plexiscribe/toc.js', import.meta.url), 'utf8');
  // The only construction allowed is the single module-level hoist.
  assert.doesNotMatch(src, /const re = new RegExp\(HEADING_RE\.source/);
  assert.match(src, /const HEADING_MATCHER = new RegExp\(HEADING_RE\.source, HEADING_RE\.flags\);/);
  assert.equal(src.match(/new RegExp\(HEADING_RE\.source/g).length, 1);
  assert.match(src, /re\.lastIndex = 0/);
});
