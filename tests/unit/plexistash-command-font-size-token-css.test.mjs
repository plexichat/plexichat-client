/**
 * PlexiStash command buttons (Download / Pin / Delete / Clear) render their
 * labels at 12px. The design system already resolves 12px through the
 * --text-xs type token (0.75rem at the 16px root). This guard keeps that
 * user-facing declaration token-backed and verifies the token preserves the
 * original computed size. Off-scale micro/display sizes are intentionally
 * not covered here.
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

test('plexistash command font size uses the type token', () => {
  const cmd = blockFor('.plexistash-command');
  assert.match(cmd, /font-size:\s*var\(--text-xs\)\s*;/, 'command label uses the 12px type token');
  assert.doesNotMatch(cmd, /font-size:\s*\d+px\s*;/, 'no hard-coded pixel font size remains');
});

test('the token preserves the original computed size', () => {
  assert.match(TOKENS, /--text-xs:\s*0\.75rem\s*;/, '--text-xs resolves to 12px at the 16px root');
});
