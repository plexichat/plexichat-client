/**
 * `.plexisum-format-rule-row.is-editing` — token-backed state regression.
 *
 * JS (src/js/suite/apps/plexisum/workspace/panels-formatting.js) adds
 * `.is-editing` to a conditional-format rule row while that rule is being
 * edited, but the committed tree had no CSS rule for that state.
 * suite/plexisum.css now marks it with the themed accent edge/fill, matching
 * the other PlexiSum active states. Text-only CSS/JS contract assertions:
 * no DOM, no deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CSS = fs.readFileSync(path.join(ROOT, 'src/css/suite/plexisum.css'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'src/js/suite/apps/plexisum/workspace/panels-formatting.js'), 'utf8');
const VARS = fs.readFileSync(path.join(ROOT, 'src/css/base/variables.css'), 'utf8');

function editingRule(source) {
  const match = /\.plexisum-format-rule-row\.is-editing\s*\{([^{}]*)\}/m.exec(source);
  assert.ok(match, 'expected a `.plexisum-format-rule-row.is-editing { ... }` rule in suite/plexisum.css');
  return match[1];
}

test('app JS still emits the is-editing state on a conditional-format rule row', () => {
  assert.match(JS, /rowEl\.classList\.add\(['"]is-editing['"]\)/,
    'panels-formatting.js must add .is-editing to the rule row being edited');
});

test('the JS-applied rule-row editing state has a CSS rule', () => {
  assert.match(CSS, /\.plexisum-format-rule-row\.is-editing\s*\{/,
    'suite/plexisum.css must define a rule for the JS-emitted .is-editing state');
});

test('the editing cue uses existing theme tokens', () => {
  const rule = editingRule(CSS);
  assert.match(rule, /border-color:\s*var\(--accent\)\s*;/,
    'the editing row edge must use the --accent token');
  assert.match(rule, /background:\s*var\(--accent-soft, var\(--bg-hover\)\)\s*;/,
    'the editing row fill must use the --accent-soft token with --bg-hover fallback');
});

test('--accent / --accent-soft are existing theme-aware design tokens', () => {
  assert.match(VARS, /--accent\s*:/, '--accent must be declared by the theme palette');
  assert.match(VARS, /--accent-soft\s*:/, '--accent-soft must be declared by the theme palette');
});

test('the editing rule introduces no hard-coded colour literals', () => {
  const rule = editingRule(CSS);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
    'the editing cue must not add a magic colour value');
});
