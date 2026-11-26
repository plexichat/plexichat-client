/**
 * Contrast guard for the Data Export intro paragraph.
 *
 * The Account > Your Data section injects a `.data-export-intro` panel whose
 * explanatory paragraph was painted with `var(--text, #e5e7eb)`. No theme in
 * the client declares `--text`, so the fixed light-grey fallback always won:
 * on the light theme's white `.data-export-intro` card (--bg-elevated:
 * oklch(100% 0 0)) that is ~1.3:1, far below the 4.5:1 AA floor for body copy.
 * `--text-primary` is declared in every theme (dark ink on light cards, light
 * ink on dark cards) and clears AA on both. Geometry and markup are untouched.
 *
 * Scalar CSS/markup/token assertions only -- no happy-dom DOM construction or
 * deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const JS_URL = new URL('../../src/js/settings/account/data-export.js', import.meta.url);
const VARS_URL = new URL('../../src/css/base/variables.css', import.meta.url);

const plainCss = readFileSync(CSS_URL, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** First rule whose selector contains `anchor`: prelude + block as scalars. */
function ruleFor(anchor) {
  const at = plainCss.indexOf(anchor);
  assert.notEqual(at, -1, `missing CSS rule anchored at ${anchor}`);
  const open = plainCss.indexOf('{', at);
  const close = plainCss.indexOf('}', open);
  assert.ok(open > -1 && close > open, `unbalanced CSS block for ${anchor}`);
  return {
    prelude: plainCss.slice(plainCss.lastIndexOf('}', open) + 1, open),
    block: plainCss.slice(open + 1, close),
  };
}

const copyRule = ruleFor('.data-export-intro-copy');

test('the settings data-export intro paragraph is really rendered', () => {
  const js = readFileSync(JS_URL, 'utf8');
  assert.match(js, /className\s*=\s*['"]data-export-intro-copy['"]/,
    'data-export.js must still emit the intro copy class');
  assert.match(js, /body\.textContent\s*=/,
    'the intro paragraph must still receive its explanatory text');
});

test('the intro copy rule keeps its selector and layout tokens', () => {
  assert.match(copyRule.prelude, /\.data-export-intro-copy\b/,
    'rule selector must still target the intro copy');
  assert.match(copyRule.block, /margin:\s*0 0 var\(--space-sm\)\s*;/,
    'margin token must stay');
  assert.match(copyRule.block, /font-size:\s*var\(--text-sm\)\s*;/,
    'font-size token must stay');
});

test('intro copy uses themed primary ink, not the undefined --text token', () => {
  assert.match(copyRule.block, /color:\s*var\(--text-primary\)\s*;/,
    'body copy must follow the themed page ink');
  assert.doesNotMatch(copyRule.block, /var\(--text\s*,/,
    'the undefined --text token fell through to a light-grey fallback');
  assert.doesNotMatch(copyRule.block, /#e5e7eb/,
    'hard-coded light grey fails AA on the light-theme white card');
});

test('--text is undeclared while --text-primary exists in every theme', () => {
  const vars = readFileSync(VARS_URL, 'utf8');
  assert.doesNotMatch(vars, /--text\s*:/,
    'no theme declares --text, so the old fallback was unconditional');
  assert.match(vars, /--text-primary\s*:/,
    'the themed ink token must be available');
  const lightAt = vars.indexOf('[data-theme="light"]');
  assert.notEqual(lightAt, -1, 'light theme block missing');
  const lightEnd = vars.indexOf('}', lightAt);
  assert.match(vars.slice(lightAt, lightEnd), /--text-primary:/,
    'light theme must declare --text-primary');
  assert.match(vars.slice(0, lightAt), /--text-primary:/,
    'base/dark theme must declare --text-primary');
});
