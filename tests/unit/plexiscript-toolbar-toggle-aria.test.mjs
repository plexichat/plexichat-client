// Regression: PlexiScript editor toolbar toggles (Line Numbers, Word Wrap,
// Minimap) mirrored their on/off state only to the visual `.active` class,
// leaving aria-pressed missing/stale across every UI state change. Scalar
// assertions only: mock setAttribute objects, no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTogglePressed } from '../../src/js/plexiscript/toggle-aria.js';

function mockButton() {
  const attrs = {};
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = value; },
  };
}

test('setTogglePressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setTogglePressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setTogglePressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setTogglePressed tolerates a missing button', () => {
  assert.equal(setTogglePressed(null, true), 'true');
  assert.equal(setTogglePressed(undefined, false), 'false');
});

test('toolbar markup declares an initial aria-pressed for each toggle', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');
  for (const label of ['Line Numbers', 'Word Wrap', 'Minimap']) {
    assert.equal(src.includes('aria-label="' + label + '" aria-pressed="false"'), true, label);
  }
});

test('every toggle state-change path keeps aria-pressed in sync', () => {
  const toolbar = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');
  for (const needle of [
    'setTogglePressed(this, state.showLineNumbers);',
    'setTogglePressed(linesBtn, state.showLineNumbers);',
    'setTogglePressed(this, state.wordWrap);',
    'setTogglePressed(wrapBtn, state.wordWrap);',
    'setTogglePressed(minimapBtn, state.showMinimap);',
  ]) {
    assert.equal(toolbar.includes(needle), true, needle);
  }
  const minimap = readFileSync(new URL('../../src/js/plexiscript/minimap.js', import.meta.url), 'utf8');
  assert.equal(minimap.includes('setTogglePressed(btn, state.showMinimap);'), true);
});
