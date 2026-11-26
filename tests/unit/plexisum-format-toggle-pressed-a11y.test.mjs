// Regression: PlexiSum formatting toolbar toggles (Bold, Italic, Underline and
// the three alignment buttons) mirrored their on/off state only into the
// visual `.is-active` class. Screen-reader users heard six identical buttons
// with no pressed state, and that state went stale on every cell selection or
// format change. Scalar/attribute assertions only: mock setAttribute objects
// and source strings -- no happy-dom DOM deep-diff (see scripts/run-node-test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setFormatPressed } from '../../src/js/suite/apps/plexisum/workspace/format-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setFormatPressed writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setFormatPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setFormatPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setFormatPressed tolerates a missing button', () => {
  assert.equal(setFormatPressed(null, true), 'true');
  assert.equal(setFormatPressed(undefined, false), 'false');
});

test('format buttons declare an initial aria-pressed at creation', () => {
  const src = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/surface.js', import.meta.url), 'utf8');
  assert.ok(src.includes("import { setFormatPressed } from './format-aria.js';"), 'helper imported at creation site');
  assert.ok(src.includes('setFormatPressed(button, false);'), 'initial aria-pressed=false written');
});

test('every format toggle sync path keeps aria-pressed in step with .is-active', () => {
  const src = readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8');
  for (const needle of [
    "import { setFormatPressed } from './format-aria.js';",
    'const bold = Boolean(current.bold);',
    'const italic = Boolean(current.italic);',
    'const underline = Boolean(current.underline);',
    'setFormatPressed(boldBtn, bold);',
    'setFormatPressed(italicBtn, italic);',
    'setFormatPressed(underlineBtn, underline);',
    'const selected = button.dataset.align === (current.align || \'left\');',
    'setFormatPressed(button, selected);',
  ]) {
    assert.ok(src.includes(needle), needle);
  }
});
