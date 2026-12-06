/**
 * Composer slash-popup surface regression.
 *
 * The runtime-injected `.slash-command-menu` CSS in listeners-composer.js
 * reads `var(--surface-2)` with no fallback for its background. That token was
 * defined nowhere, so the declaration was invalid at computed-value time and
 * the dropdown painted transparent over the message list. messages.css already
 * styles the same menu on `var(--bg-elevated)`, so alias --surface-2 to that
 * canonical token and both rules resolve to one opaque, theme-aware surface.
 *
 * Scalar/attribute assertions only; no DOM, no happy-dom deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const VARS = read('src/css/base/variables.css');
const JS = read('src/js/app/listeners-composer.js');
const MESSAGES = read('src/css/features/messages.css');

function rootBlock(css) {
  const start = css.indexOf(':root {');
  assert.notEqual(start, -1, 'expected a :root { ... } token block');
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  assert.fail('unbalanced :root block');
}

test('the injected slash-menu CSS consumes --surface-2 for its background (non-vacuity)', () => {
  assert.match(
    JS,
    /style\.textContent\s*=\s*'[^']*\.slash-command-menu\s*\{[^']*background:\s*var\(--surface-2\)\s*;/,
    'the alias is only useful while the injected menu rule still reads it',
  );
});

test('--surface-2 is defined in :root and resolves to the canonical elevated surface', () => {
  const decl = /(?:^|;)\s*--surface-2\s*:\s*([^;]+);/m.exec(rootBlock(VARS));
  assert.ok(decl, '--surface-2 must be defined (the injected CSS has no fallback)');
  assert.match(decl[1].trim(), /^var\(--bg-elevated\)\s*$/, 'alias must track --bg-elevated');
  assert.doesNotMatch(decl[1], /oklch\(|\brgb\(|#[0-9a-f]{3,8}\b/i, 'alias must be token-backed');
});

test('the canonical slash-menu rule uses the same theme-aware surface', () => {
  const rule = /\.slash-command-menu\s*\{([\s\S]*?)\}/.exec(MESSAGES);
  assert.ok(rule, 'expected the messages.css .slash-command-menu rule');
  assert.match(rule[1], /background:\s*var\(--bg-elevated\)\s*;/);
});
