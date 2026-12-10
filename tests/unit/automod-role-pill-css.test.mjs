/**
 * AutoMod role-selector pill styling guard.
 *
 * server-automod.js renders `<span class="role-pill-mini" ...>` for each role
 * in the AutoMod applied-roles selector, carrying a per-role colour on the
 * left border but no class rule of its own in the committed tree. The name
 * rendered as bare inline text instead of a themed mini badge. The rule now
 * gives it a token-backed pill with real spacing. Scalar CSS/JS assertions
 * only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/servers.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/modules/servers/parts/server-automod.js');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
  const marker = `${selector} {`;
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return css.slice(open + 1, close);
}

test('AutoMod role selector emits a classed role pill', () => {
  assert.match(js, /<span class="role-pill-mini"/,
    'applied-role rows render a classed pill span');
  assert.match(js, /border-left: 3px solid/,
    'per-role colour cue is carried inline on the pill');
});

test('the role pill is a themed mini badge with real spacing', () => {
  const rule = blockFor('.role-pill-mini');
  assert.match(rule, /display:\s*inline-block\s*;/, 'pill needs an inline-block box');
  assert.match(rule, /padding:\s*2px 8px\s*;/, 'pill needs breathing room');
  assert.match(rule, /border-radius:\s*var\(--radius-sm\)\s*;/, 'pill needs rounded corners');
  assert.match(rule, /background:\s*var\(--bg-tertiary\)\s*;/, 'quiet themed surface');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'themed readable ink');
  assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'smaller than surrounding text');
  assert.match(rule, /line-height:\s*var\(--leading-tight\)\s*;/, 'tight token line height');
  assert.match(rule, /vertical-align:\s*middle\s*;/, 'align with the checkbox row');
  assert.match(rule, /white-space:\s*nowrap\s*;/, 'role name must not wrap');
});

test('an overlong role name truncates inside the pill instead of overhanging the row', () => {
  const rule = blockFor('.role-pill-mini');
  assert.match(rule, /max-width:\s*100%\s*;/, 'pill must not exceed the checkbox row');
  assert.match(rule, /overflow:\s*hidden\s*;/, 'the overflow must be clipped for the ellipsis');
  assert.match(rule, /text-overflow:\s*ellipsis\s*;/, 'truncation must read as an ellipsis');
  // The cut is visual only: the full server-supplied name stays in the DOM,
  // so the checkbox row's accessible name is never abbreviated.
  assert.match(js, /<span class="role-pill-mini"[^>]*>\$\{escapeHtml\(role\.name\)\}<\/span>/,
    'the pill renders the full escaped role name');
  assert.doesNotMatch(js, /role\.name\.(slice|substring|substr)\(/,
    'the role name must not be shortened in the DOM');
});

test('the role-pill rule introduces no hard-coded colours', () => {
  const rule = blockFor('.role-pill-mini');
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/, 'pill ink/fill must stay theme-aware');
});
