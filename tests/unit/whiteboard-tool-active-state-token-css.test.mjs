/**
 * `.whiteboard-tool-btn.active` — theme-token state regression.
 *
 * src/js/whiteboard/tools.js toggles `.active` on the currently selected
 * tool button (and minimap-notes.js on the minimap toggle), but the state
 * fill/edge were hard-coded indigo literals (`rgb(99 102 241 / ...)`) that
 * ignored the active theme and dropped below the 3:1 non-text contrast floor
 * on light surfaces. features/whiteboard.css now binds them to the existing
 * theme-aware accent tokens while keeping the already-themed ink.
 *
 * Scalar/source-text assertions only: no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(new URL('../../src/css/features/whiteboard.css', import.meta.url), 'utf8');
const JS = readFileSync(new URL('../../src/js/whiteboard/tools.js', import.meta.url), 'utf8');
const JS_MINI = readFileSync(new URL('../../src/js/whiteboard/minimap-notes.js', import.meta.url), 'utf8');
const TOKENS = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');

function activeRule(source) {
  const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const m = /\.whiteboard-tool-btn\.active\s*\{([^{}]*)\}/m.exec(plain);
  assert.ok(m, 'expected a `.whiteboard-tool-btn.active { ... }` rule in whiteboard.css');
  return m[1];
}

test('whiteboard JS emits the active state on tool buttons', () => {
  assert.match(JS, /btn\.classList\.toggle\(['"]active['"]\s*,\s*state\.tool === tool\.id\)/,
    'tools.js must toggle .active on the selected tool button');
});

test('whiteboard JS also emits the active state on the minimap toggle', () => {
  assert.match(JS_MINI, /btn\.classList\.toggle\(['"]active['"]\s*,\s*state\.minimapVisible\)/,
    'minimap-notes.js must toggle .active on the minimap button');
});

test('the JS-applied active tool state has a CSS rule with themed fill and edge', () => {
  const rule = activeRule(CSS);
  assert.match(rule, /background:\s*var\(--accent-soft,\s*var\(--bg-hover\)\)\s*;/,
    'active fill must use --accent-soft with --bg-hover fallback');
  assert.match(rule, /box-shadow:\s*inset 0 0 0 1px var\(--accent-ink,\s*var\(--border-strong\)\)\s*;/,
    'active edge must use --accent-ink with --border-strong fallback');
});

test('the already-themed active ink is preserved', () => {
  const rule = activeRule(CSS);
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/,
    'the state ink must remain the theme-aware --text-primary token');
  assert.doesNotMatch(rule, /--color-primary-contrast/);
});

test('the active state rule introduces no bare colour literals', () => {
  const rule = activeRule(CSS);
  assert.doesNotMatch(rule, /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
    'the active state must not use magic colour values');
  assert.doesNotMatch(CSS, /rgb\(99\s+102\s+241/,
    'the old hard-coded indigo wash must be gone from whiteboard.css');
});

test('the referenced accent tokens are existing theme-aware design tokens', () => {
  assert.match(TOKENS, /--accent-soft\s*:/, '--accent-soft must be declared by the palette');
  assert.match(TOKENS, /--accent-ink\s*:/, '--accent-ink must be declared by the palette');
  assert.match(TOKENS, /--border-strong\s*:/, '--border-strong must be declared by the palette');
  assert.match(TOKENS, /--bg-hover\s*:/, '--bg-hover must be declared by the palette');
});

test('other fixed whiteboard surfaces remain intact', () => {
  assert.match(CSS, /\.whiteboard-title-wrap i\s*\{[^}]*color:\s*var\(--accent-ink\)/,
    'glyph ink fix must remain intact');
  assert.match(CSS, /\.whiteboard-tool-btn:disabled\s*\{[^}]*outline:\s*1px dashed/,
    'disabled non-colour cue must remain intact');
});
