/**
 * JS-applied layout-mode body state — token-backed shell regression.
 *
 * src/js/ui/theme.js applyLayoutMode() and src/js/settings/utils.js
 * applyLayoutMode() put `.layout-<mode>` on <body> (layout-next /
 * layout-classic / layout-compact / layout-mobile) when the PlexiTheme bridge
 * is absent. The committed tree had no CSS rule for any of those state
 * classes, so the fallback layout mode carried no themed shell surface.
 * layout/grid.css now mirrors the existing --bg-primary / --text-primary
 * tokens for that state. Text-only CSS/JS contract assertions: no DOM, no
 * deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const grid = read('../../src/css/layout/grid.css');
const tokens = read('../../src/css/base/variables.css');
const themeJs = read('../../src/js/ui/theme.js');
const settingsJs = read('../../src/js/settings/utils.js');

/** Declaration body of the grouped `body.layout-*` rule (flat block). */
function layoutStateRule(source) {
  const start = source.indexOf('body.layout-next');
  assert.notEqual(start, -1, 'grid.css must define a body.layout-next rule');
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.notEqual(close, -1, 'unbalanced body.layout-* rule');
  return source.slice(open + 1, close);
}

test('the app JS emits concrete layout-mode state classes on <body>', () => {
  assert.match(themeJs, /'layout-' \+ mode/,
    'ui/theme.js must apply the layout-<mode> state class');
  assert.match(settingsJs, /layout-\$\{mode\}/,
    'settings/utils.js must apply the layout-<mode> state class');
});

test('grid.css has a rule for every JS-applied layout-mode state class', () => {
  assert.match(grid, /body\.layout-next\s*,/, 'missing .layout-next selector');
  assert.match(grid, /body\.layout-classic\s*,/, 'missing .layout-classic selector');
  assert.match(grid, /body\.layout-compact\s*,/, 'missing .layout-compact selector');
  assert.match(grid, /body\.layout-mobile\s*\{/, 'missing .layout-mobile selector');
});

test('the layout-mode rule reuses existing theme tokens', () => {
  const rule = layoutStateRule(grid);
  assert.match(rule, /background:\s*var\(--bg-primary\)\s*;/,
    'shell surface must use the --bg-primary token');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/,
    'shell ink must use the --text-primary token');
  assert.match(tokens, /--bg-primary\s*:/, '--bg-primary must exist in variables.css');
  assert.match(tokens, /--text-primary\s*:/, '--text-primary must exist in variables.css');
});

test('the rule introduces no hard-coded colour literals', () => {
  const rule = layoutStateRule(grid);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|(?:^|[^\w-])rgb\(/i,
    'the layout-mode cue must not add a magic colour value');
});
