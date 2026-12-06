/**
 * Join-flow modal backdrop — scalar CSS-text assertions only.
 *
 * src/js/join.js builds the federated remote-profile modal and the instance
 * panel with a `<div class="modal-backdrop"></div>` child, and wires a
 * click-to-dismiss handler on it. The committed stylesheets defined the
 * canonical `.modal-overlay` scrim but had no `.modal-backdrop` rule anywhere,
 * so the backdrop collapsed to an empty block: the page behind the dialog
 * stayed bright and the dialog text lost contrast. modals.css now gives it the
 * same token-backed scrim. No happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/join.js');

/** Declaration block of an exact `selector { ... }` rule. */
function ruleBody(selector) {
  const marker = `${selector} {`;
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return css.slice(open + 1, close);
}

test('join.js emits and wires the modal-backdrop child (non-vacuity)', () => {
  const hits = js.match(/class="modal-backdrop"/g) || [];
  assert.ok(hits.length >= 2, 'both Join dialogs must emit the backdrop element');
  assert.match(js, /querySelector\('\.modal-backdrop'\)/, 'backdrop keeps its click-to-dismiss handler');
});

test('modal-backdrop has a rule of its own', () => {
  assert.doesNotThrow(() => ruleBody('.modal-backdrop'));
});

test('backdrop matches the canonical modal-overlay scrim', () => {
  for (const sel of ['.modal-overlay', '.modal-backdrop']) {
    const body = ruleBody(sel);
    assert.match(body, /position:\s*absolute\s*;/, `${sel} must cover the modal box`);
    assert.match(body, /inset:\s*0\s*;/, `${sel} must fill the viewport-fixed modal`);
    assert.match(body, /background:\s*rgb\(0,\s*0,\s*0,\s*0\.55\)\s*;/, `${sel} must dim the page behind the dialog`);
    assert.match(body, /backdrop-filter:\s*blur\(4px\)\s*;/, `${sel} must blur the background`);
    assert.match(body, /z-index:\s*var\(--z-modal-backdrop\)\s*;/, `${sel} must stack behind content with a theme token`);
  }
});

test('scrim uses a design-system token (no hard-coded hex/hsl)', () => {
  assert.doesNotMatch(ruleBody('.modal-backdrop'), /#[0-9a-fA-F]{3,8}\b|\bhsl a?\(/, 'backdrop must stay theme-aware');
  assert.match(variables, /--z-modal-backdrop:/, 'z-index token must exist in the design system');
});

test('modal base layout remains intact', () => {
  assert.match(ruleBody('.modal'), /position:\s*fixed\s*;/);
  assert.match(ruleBody('.modal-content'), /position:\s*relative\s*;/);
});
