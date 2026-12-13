/**
 * `.plexiboard-connection-icon` — token-backed icon-scale regression.
 *
 * presence.js emits `.plexiboard-connection-icon` on the Phosphor glyph in the
 * PlexiBoard presence badge, but the committed tree had no CSS rule for that
 * state class: the glyph inherited the badge's 12px body-text metrics instead
 * of a defined icon scale. phosphor.css now gives it a token-backed step up
 * and a single tight line box. Scalar / attribute assertions only — no DOM,
 * no happy-dom, no deep object diffs (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/phosphor.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const presenceJs = read('../../src/js/suite/apps/plexiboard/presence.js');
const artifactsCss = read('../../src/css/features/artifacts.css');

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBlock(source, selector) {
  for (const m of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector.trim())) return m[2];
  }
  assert.fail(`expected a \`${selector} { ... }\` rule in phosphor.css`);
}

test('presence JS emits the connection-state icon class (non-vacuity)', () => {
  assert.ok(presenceJs.includes("'plexiboard-connection-icon'"),
    'presence.js must pass the state class to icon()');
  assert.match(presenceJs, /iconNode\.className = .*plexiboard-connection-icon/,
    'presence.js must re-apply the state class on in-place updates');
});

test('phosphor.css now has a rule for the emitted state class', () => {
  assert.doesNotThrow(
    () => ruleBlock(css, '.plexiboard-connection-icon'),
    '.plexiboard-connection-icon must have a CSS rule',
  );
});

test('the state glyph uses an existing type token and a tight line box', () => {
  const rule = ruleBlock(css, '.plexiboard-connection-icon');
  assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/,
    'icon scale must come from the --text-sm type token');
  assert.match(rule, /line-height:\s*1\s*;/,
    'single tight line box, no inherited body-text leading');
});

test('the new rule introduces no hard-coded colour literals', () => {
  assert.doesNotMatch(ruleBlock(css, '.plexiboard-connection-icon'),
    /#(?:[0-9a-f]{3,8})\b|\b(?:rgba?|hsla?|oklch)\(/i,
    'the state glyph must not add a magic colour value');
});

test('referenced token is defined and the badge keeps its own ink/metrics', () => {
  assert.match(variables, /--text-sm:\s*0\.875rem/, '14px icon token must be defined');
  assert.match(artifactsCss, /\.plexiboard-connection\s*\{[^}]*font-size:\s*var\(--text-xs\)/,
    'the badge base keeps its 12px text metrics');
  assert.match(artifactsCss, /\.plexiboard-connection\s*\{[^}]*color:\s*var\(--text-muted\)/,
    'the badge base keeps its token-backed muted ink');
});

test('base Phosphor glyph rules remain intact', () => {
  // Keyed on the `.ph` base class every icon emitter carries, not the old
  // document-wide `[class^="ph-"]` attribute match (perf: class-indexed).
  assert.match(css, /\.ph\s*\{[^}]*display:\s*inline-flex/,
    'the base display rule stays intact');
  assert.match(css, /\.ph::before\s*\{[^}]*color:\s*inherit/,
    'glyphs keep inheriting themed ink');
  assert.doesNotMatch(css, /\[class[*^]=" ph-"\]|\[class\^="ph-"\]/,
    'no document-wide class-attribute match remains in the base rules');
});
