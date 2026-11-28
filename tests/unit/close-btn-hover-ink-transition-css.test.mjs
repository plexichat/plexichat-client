/**
 * UI-240: `.close-btn` swapped its hover ink instantly while every sibling
 * control in buttons.css (`.icon-btn`, `.header-action-btn`, `.text-btn`,
 * `.option-btn`, ...) tweens the same kind of colour change with the shared
 * --transition token. Even `.modal-profile .close-btn`, a direct
 * specialisation of this same component, carries the token tween. Give the
 * base close button that same token-backed ink tween.
 *
 * The global `@media (prefers-reduced-motion: reduce)` guard in base/reset.css
 * already forces `transition-duration: 0.01ms !important` on every element, so
 * the new tween is motion-safe without a duplicate component-level guard.
 *
 * Scalar stylesheet text assertions only -- no happy-dom DOM deep diffs.
 * CSS is read from committed blobs (not the dirty working tree, which may hold
 * decoys). Set UI240_CSS_REF to an older ref to prove the test fails pre-fix.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
  return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
    env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
}

const REF = process.env.UI240_CSS_REF || 'HEAD';
const committed = (rel) => git('cat-file', 'blob', REF + ':' + rel);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const CSS = strip(committed('src/css/components/buttons.css'));
const PROFILE = strip(committed('src/css/features/profile.css'));
const RESET = strip(committed('src/css/base/reset.css'));
const TOKENS = committed('src/css/base/variables.css');

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
  const open = source.indexOf('{', from);
  assert.notEqual(open, -1, 'missing opening brace');
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('unbalanced block');
}

function ruleBody(source, literal) {
  const at = source.indexOf(literal);
  assert.notEqual(at, -1, 'missing rule: ' + JSON.stringify(literal));
  return blockBody(source, at);
}

function reducedMotionBlocks(source) {
  const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
  const blocks = [];
  let match;
  while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
  return blocks;
}

const BASE = '.close-btn {';
const HOVER = '.close-btn:hover {';

test('the close button still swaps only ink on hover', () => {
  const base = ruleBody(CSS, BASE);
  const hover = ruleBody(CSS, HOVER);
  assert.match(base, /color:\s*var\(--text-secondary\)\s*;/);
  assert.match(hover, /color:\s*var\(--text-primary\)\s*;/);
  assert.doesNotMatch(hover, /\b(?:background|border-color|transform|opacity)\s*:/,
    'hover must stay an ink-only state change');
});

test('the base close button carries a token-backed ink tween', () => {
  const base = ruleBody(CSS, BASE);
  const decl = base.match(/transition:\s*([^;]+);/);
  assert.ok(decl, 'base .close-btn rule must declare a transition');
  assert.match(decl[1], /\bcolor\b/, 'tween the ink that actually changes');
  assert.match(decl[1], /var\(--transition\)/, 'use the shared token');
  assert.doesNotMatch(decl[1], /\d+(?:\.\d+)?m?s\b/, 'use the token, not a raw duration');
  assert.doesNotMatch(base, /transition:\s*none\s*;/);
});

test('the tween matches the sibling close button in the profile modal', () => {
  const modal = ruleBody(PROFILE, '.modal-profile .close-btn {');
  assert.match(modal, /transition:\s*var\(--transition\)\s*;/);
  assert.match(TOKENS, /--transition:\s*0\.2s ease\s*;/);
});

test('reduced motion neutralises the new tween via the global guard', () => {
  const guards = reducedMotionBlocks(RESET).filter((block) =>
    /transition-duration:\s*0\.01ms\s*!important/.test(block));
  assert.equal(guards.length, 1, 'one global guard must clamp every transition duration');
  assert.match(guards[0], /\*::?before|\*/, 'the guard must cover all elements');

  // No unconditional `transition: none` may leak outside a reduced-motion block.
  let withoutGuards = CSS;
  for (const block of reducedMotionBlocks(CSS)) withoutGuards = withoutGuards.replace(block, '');
  assert.doesNotMatch(withoutGuards, /\.close-btn[\s\S]{0,200}?transition:\s*none\s*;/);
});
