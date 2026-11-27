/**
 * `.is-unavailable` element-state — token-backed cue regression.
 *
 * JS (suite/home/app-cards.js, suite/launcher/home-view.js and
 * suite/apps/plexistash/sharing.js) flags non-activatable tiles and
 * permission cells with `.is-unavailable`, but the committed tree had no CSS
 * rule for that state. base/reset.css now mutes its ink and boundary with
 * existing design tokens. Text-only CSS contract assertions: no DOM, no deep
 * object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS_DIR = fileURLToPath(new URL('../../src/css', import.meta.url));
const RESET_CSS = fs.readFileSync(path.join(CSS_DIR, 'base/reset.css'), 'utf8');

function unavailableRule(source) {
  const match = /\.is-unavailable\s*\{([^{}]*)\}/m.exec(source);
  assert.ok(match, 'expected a `.is-unavailable { ... }` rule in base/reset.css');
  return match[1];
}

test('the JS-applied unavailable state has a CSS rule', () => {
  assert.match(RESET_CSS, /\.is-unavailable\s*\{/,
    'base/reset.css must define a rule for the JS-emitted .is-unavailable state');
});

test('the unavailable cue uses existing design tokens', () => {
  const rule = unavailableRule(RESET_CSS);
  assert.match(rule, /color:\s*var\(--text-muted\)\s*;/,
    'unavailable ink must use the --text-muted token');
  assert.match(rule, /border-color:\s*var\(--border-strong\)\s*;/,
    'unavailable boundary must use the --border-strong token');
});

test('the rule introduces no hard-coded colour literals', () => {
  const rule = unavailableRule(RESET_CSS);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
    'the unavailable cue must not add a magic colour value');
});

test('the normal-theme rule precedes the forced-colors disabled override', () => {
  const ruleIdx = RESET_CSS.indexOf('.is-unavailable {');
  const fcIdx = RESET_CSS.indexOf('Forced-colors disabled controls');
  assert.ok(ruleIdx !== -1 && fcIdx !== -1 && ruleIdx < fcIdx,
    'forced-colors disabled rule must come later so it wins at equal specificity');
});
