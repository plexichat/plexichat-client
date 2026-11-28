/**
 * Focused scalar CSS regression for the user-panel username leading sweep.
 * `.user-info .username` duplicated the --leading-snug token (1.4) as a raw
 * literal. Reusing the token keeps the rendered leading identical while
 * keeping the typography scale in one place. Text/scalar assertions only --
 * no DOM, no happy-dom, no deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
  new URL('../../src/css/layout/user-panel.css', import.meta.url),
  'utf8',
);
const tokens = readFileSync(
  new URL('../../src/css/base/variables.css', import.meta.url),
  'utf8',
);

function blockFor(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
  assert.ok(m, `missing rule: ${selector}`);
  const open = source.indexOf('{', m.index + m[0].length - 1);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail(`unbalanced block: ${selector}`);
}

const block = blockFor(css, '.user-info .username');

test('--leading-snug is the existing 1.4 design token', () => {
  assert.match(tokens, /--leading-snug:\s*1\.4\s*;/);
});

test('username reuses the token instead of a duplicate literal', () => {
  assert.match(block, /line-height:\s*var\(--leading-snug\)\s*;/);
  assert.doesNotMatch(block, /line-height:\s*1\.4\s*;/);
});

test('the rest of the username rule is unchanged', () => {
  assert.match(block, /font-size:\s*var\(--text-sm\)\s*;/);
  assert.match(block, /white-space:\s*nowrap\s*;/);
});
