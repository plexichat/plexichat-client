/**
 * A11y regression (WCAG 1.3.1 / 4.1.2): the "Regex Tester (re2)" dialog in
 * server settings rendered visible labels beside its pattern input and test
 * content textarea, but never associated them (no for/id). Each control's
 * only programmatic name was its placeholder. The labels now name the
 * controls via for/id while the placeholders remain as hints.
 *
 * Scalar/source-attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url),
  'utf8',
);

function around(marker, after = 180) {
  const i = SRC.indexOf(marker);
  assert.notEqual(i, -1, `expected marker in source: ${marker}`);
  return SRC.slice(i, i + marker.length + after);
}

test('regex pattern input has an associated visible label and keeps its placeholder', () => {
  assert.ok(
    SRC.includes('<label for="test-regex-pattern">Regex Pattern</label>'),
    'visible Regex Pattern label must be associated with its input via for/id',
  );
  const w = around('<input type="text" id="test-regex-pattern"');
  assert.match(w, /placeholder="\^hello\.\*"/, 'placeholder hint is preserved');
  assert.match(w, /type="text"/, 'control remains a text input');
});

test('test content textarea has an associated visible label and keeps its placeholder', () => {
  assert.ok(
    SRC.includes('<label for="test-regex-content">Test Content</label>'),
    'visible Test Content label must be associated with its textarea via for/id',
  );
  assert.ok(SRC.includes('<textarea id="test-regex-content"'), 'control remains a textarea');
  const w = around('id="test-regex-content"');
  assert.match(w, /placeholder="Type something to test\.\.\."/, 'placeholder hint is preserved');
});

test('label for values resolve to exactly one control id each', () => {
  for (const id of ['test-regex-pattern', 'test-regex-content']) {
    const labels = (SRC.match(new RegExp(`<label for="${id}"`, 'g')) || []).length;
    const controls = (SRC.match(new RegExp(`\\bid="${id}"`, 'g')) || []).length;
    assert.equal(labels, 1, `${id}: exactly one associated label`);
    assert.equal(controls, 1, `${id}: exactly one control id`);
  }
});
