/**
 * Focused CSS guard: the PlexiScribe editor takes its sans stack from the
 * shared design token. Scalar string assertions only -- no happy-dom
 * construction and no DOM deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/plexiscribe.css', import.meta.url);
const TOKENS_URL = new URL('../../src/css/base/variables.css', import.meta.url);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(css);
  assert.ok(m, `expected an exact \`${selector} { ... }\` rule in plexiscribe.css`);
  return m[1];
}

test('--font-sans is the vendored Inter-first stack', () => {
  const tokens = readFileSync(TOKENS_URL, 'utf8');
  assert.match(tokens,
    /--font-sans:\s*'Inter', system-ui, -apple-system, 'Segoe UI', roboto, sans-serif\s*;/);
  assert.match(tokens,
    /@font-face\s*\{[\s\S]*?font-family:\s*Inter\s*;[\s\S]*?inter-latin-wght-normal\.woff2/);
});

test('.plexiscribe-editor uses the token instead of a hard-coded stack', () => {
  const body = ruleBody(readFileSync(CSS_URL, 'utf8'), '.plexiscribe-editor');
  assert.match(body, /font-family:\s*var\(--font-sans\)\s*;/,
    'the editor must use the shared sans token');
  assert.doesNotMatch(body, /font-family:\s*Inter\b/,
    'no hard-coded Inter stack on the editor');
  assert.match(body, /font-size:\s*12pt\s*;/, 'editor type size unchanged');
  assert.match(body, /line-height:\s*1\.6\s*;/, 'editor leading unchanged');
});
