/**
 * `.suite-app-picker.is-loading` — token-backed busy-boundary regression.
 *
 * JS (src/js/suite/shared/picker-skeleton.js) toggles `.is-loading` on the
 * suite app picker while its loading overlay is shown, but the committed tree
 * had no CSS rule for that state. layout/suite-shell.css now deepens its
 * boundary with an existing design token. Text-only CSS contract assertions:
 * no DOM, no deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const SHELL_CSS = fs.readFileSync(path.join(CSS_DIR, 'layout/suite-shell.css'), 'utf8');

function loadingRule(source) {
  const match = /\.suite-app-picker\.is-loading\s*\{([^{}]*)\}/m.exec(source);
  assert.ok(match, 'expected a `.suite-app-picker.is-loading { ... }` rule in layout/suite-shell.css');
  return match[1];
}

test('the JS-applied picker loading state has a CSS rule', () => {
  assert.match(SHELL_CSS, /\.suite-app-picker\.is-loading\s*\{/,
    'suite-shell.css must define a rule for the JS-emitted picker .is-loading state');
});

test('the loading boundary uses an existing design token', () => {
  const rule = loadingRule(SHELL_CSS);
  assert.match(rule, /border-color:\s*var\(--border-strong\)\s*;/,
    'the loading boundary must use the --border-strong token');
});

test('the loading rule introduces no hard-coded colour literals', () => {
  const rule = loadingRule(SHELL_CSS);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
    'the loading boundary must not add a magic colour value');
});

test('the base picker boundary remains token-backed underneath the state', () => {
  const base = /\.suite-app-picker\s*\{([^{}]*)\}/m.exec(SHELL_CSS);
  assert.ok(base, 'expected a `.suite-app-picker { ... }` base rule');
  assert.match(base[1], /border:\s*1px solid var\(--border\)\s*;/,
    'the base picker boundary must remain token-backed');
});
