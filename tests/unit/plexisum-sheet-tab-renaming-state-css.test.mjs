/**
 * `.plexisum-sheet-tab.is-renaming` — token-backed state regression.
 *
 * JS (src/js/suite/apps/plexisum/workspace/panels-views.js) adds `.is-renaming`
 * to the sheet tab while the inline rename editor is open, but the committed
 * tree had no CSS rule for that state. suite/plexisum-univer.css now marks it
 * with the themed --color-primary token. Text-only CSS/JS contract assertions:
 * no DOM, no deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CSS = fs.readFileSync(path.join(ROOT, 'src/css/suite/plexisum-univer.css'), 'utf8');
const JS = fs.readFileSync(path.join(ROOT, 'src/js/suite/apps/plexisum/workspace/panels-views.js'), 'utf8');
const VARS = fs.readFileSync(path.join(ROOT, 'src/css/base/variables.css'), 'utf8');

function renamingRule(source) {
  const match = /\.plexisum-sheet-tab\.is-renaming\s*\{([^{}]*)\}/m.exec(source);
  assert.ok(match, 'expected a `.plexisum-sheet-tab.is-renaming { ... }` rule in suite/plexisum-univer.css');
  return match[1];
}

test('app JS still emits the is-renaming state on the sheet tab', () => {
  assert.match(JS, /tab\.classList\.add\(['"]is-renaming['"]\)/,
    'panels-views.js must add .is-renaming during an inline sheet rename');
  assert.match(JS, /tab\.classList\.remove\(['"]is-renaming['"]\)/,
    'panels-views.js must remove .is-renaming when the rename settles');
});

test('the JS-applied sheet-tab renaming state has a CSS rule', () => {
  assert.match(CSS, /\.plexisum-sheet-tab\.is-renaming\s*\{/,
    'suite/plexisum-univer.css must define a rule for the JS-emitted .is-renaming state');
});

test('--color-primary is an existing theme-aware design token', () => {
  assert.match(VARS, /--color-primary:\s*var\(--accent\)\s*;/,
    '--color-primary must be a component alias for --accent');
  assert.match(VARS, /--accent\s*:/, '--accent must be declared by the theme palette');
});

test('the renaming cue uses the existing theme token', () => {
  const rule = renamingRule(CSS);
  assert.match(rule, /color:\s*var\(--color-primary\)\s*;/,
    'the renaming tab ink must use --color-primary');
  assert.match(rule, /outline:\s*1px solid var\(--color-primary\)\s*;/,
    'the renaming outline must use --color-primary');
});

test('the renaming rule introduces no hard-coded colour literals', () => {
  const rule = renamingRule(CSS);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
    'the renaming cue must not add a magic colour value');
});
