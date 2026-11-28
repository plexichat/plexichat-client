/**
 * PlexiStash card-menu items render user-facing labels at 12px. That literal
 * exactly duplicated the --text-xs type token (0.75rem = 12px at the 16px
 * root). Keeping the declaration token-backed removes the duplicate without
 * changing the computed size or the surrounding layout.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const CSS = read('../../src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = read('../../src/css/base/variables.css');

function blockFor(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
  let m;
  while ((m = re.exec(CSS)) !== null) {
    const open = CSS.indexOf('{', m.index + m[0].length - 1);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for ${selector}`);
    return CSS.slice(open + 1, close);
  }
  assert.fail(`missing CSS rule: ${selector}`);
}

test('card menu item font size uses the --text-xs type token', () => {
  const item = blockFor('.plexistash-card-menu-item');
  assert.match(item, /font-size:\s*var\(--text-xs\)\s*;/, 'user-facing label uses the 12px type token');
  assert.doesNotMatch(item, /font-size:\s*\d+px\s*;/, 'no hard-coded pixel font size remains');
});

test('the token preserves the original computed 12px size', () => {
  assert.match(TOKENS, /--text-xs:\s*0\.75rem\s*;/, '--text-xs resolves to 12px at the 16px root');
});

test('card menu item layout declarations are unchanged', () => {
  const item = blockFor('.plexistash-card-menu-item');
  for (const decl of [
    /display:\s*flex\s*;/,
    /align-items:\s*center\s*;/,
    /gap:\s*7px\s*;/,
    /font:\s*inherit\s*;/,
  ]) {
    assert.match(item, decl, `original declaration preserved: ${decl}`);
  }
});
