/**
 * A11y regression (WCAG 4.1.2): the whiteboard modal colour picker is an
 * input[type=color] whose <label> contains only a palette icon. With no text
 * and no aria-label the colour-only swatch is announced as an unnamed colour
 * picker. The standalone whiteboard view already names the same control
 * "Stroke color"; the two modal variants must match it.
 *
 * Scalar source-contract assertions only — no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lifecycle = readFileSync(
  new URL('../../src/js/whiteboard/lifecycle.js', import.meta.url),
  'utf8',
);
const openClose = readFileSync(
  new URL('../../src/js/whiteboard/open-close.js', import.meta.url),
  'utf8',
);

function colorInputLines(src) {
  return src.split('\n').filter((line) => line.includes('type="color"'));
}

test('both modal whiteboard colour swatches expose an accessible name', () => {
  const inputs = colorInputLines(lifecycle);
  assert.equal(inputs.length, 2, 'expected both modal colour input templates');
  assert.equal(
    inputs.filter((line) => line.includes('aria-label="Stroke color"')).length,
    2,
    'each colour-only swatch must carry an explicit accessible name',
  );
});

test('the icon-only palette label is preserved by the minimal fix', () => {
  assert.equal(
    lifecycle.includes('<i class="ph ph-palette"></i></label><input type="color"'),
    true,
    'palette icon label stays icon-only; only the input gains a name',
  );
});

test('modal swatch name matches the standalone whiteboard control', () => {
  assert.equal(
    openClose.includes('aria-label="Stroke color"'),
    true,
    'standalone view remains the canonical name for this control',
  );
});
