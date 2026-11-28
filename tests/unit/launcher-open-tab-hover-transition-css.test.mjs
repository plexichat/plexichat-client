/**
 * UI-235: the launcher "open in new tab" affordance is a real focusable anchor
 * appended to every launcher card. Its hover/focus-visible rule swaps the ink
 * and border colour instantly, while the sibling launcher controls tween the
 * same kind of colour change with the shared --transition token. Give the link
 * that token-backed tween and cancel it in the existing reduced-motion group.
 *
 * Scalar stylesheet text assertions only -- no happy-dom DOM deep diffs.
 * CSS and the control's JS are read from committed blobs (not the working tree,
 * which may hold decoys).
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

const REF = process.env.UI235_CSS_REF || 'HEAD';
const committed = (rel) => git('cat-file', 'blob', REF + ':' + rel);
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const CSS = strip(committed('src/css/suite/launcher.css'));
const OPEN_TAB_JS = committed('src/js/suite/launcher/open-tab.js');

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

const BASE = '\n.plexisuite-open-tab {';
const HOVER = '.plexisuite-open-tab:hover,\n.plexisuite-open-tab:focus-visible {';

test('non-vacuity: the open-tab control is a focusable link with an ink/border hover cue', () => {
  assert.match(OPEN_TAB_JS, /createElement\('a'\)/);
  assert.match(OPEN_TAB_JS, /className\s*=\s*'plexisuite-open-tab'/);
  assert.match(OPEN_TAB_JS, /setAttribute\('aria-label'/);
  const hover = ruleBody(CSS, HOVER);
  assert.match(hover, /color:\s*var\(--text-primary\)\s*;/);
  assert.match(hover, /border-color:\s*var\(--border\)\s*;/);
});

test('sibling launcher controls tween the same colour changes with the shared token', () => {
  const feed = ruleBody(CSS, '.plexisuite-feed-card {');
  assert.match(feed, /transition:\s*border-color var\(--transition\), background var\(--transition\)/);
  const feedHover = ruleBody(CSS, '.plexisuite-feed-card:hover,\n.plexisuite-feed-card:focus-visible {');
  assert.match(feedHover, /border-color:/);
  assert.match(feedHover, /background:/);
  const toggle = ruleBody(CSS, '.plexisuite-view-toggle-btn {');
  assert.match(toggle, /transition:\s*background var\(--transition\), color var\(--transition\)\s*;/);
});

test('the open-tab base rule carries the token-backed colour tween', () => {
  const base = ruleBody(CSS, BASE);
  const decl = base.match(/transition:\s*([^;]+);/);
  assert.ok(decl, 'base rule must declare a transition');
  assert.match(decl[1], /border-color\s+var\(--transition\)/);
  assert.match(decl[1], /color\s+var\(--transition\)/);
  assert.doesNotMatch(decl[1], /\d+(?:\.\d+)?m?s\b/, 'use the shared token, not a raw duration');
  assert.doesNotMatch(base, /transition:\s*none\s*;/);
});

test('resting paint and the hover cue are unchanged', () => {
  const base = ruleBody(CSS, BASE);
  assert.match(base, /border:\s*1px solid transparent\s*;/);
  assert.match(base, /background:\s*color-mix\(in srgb, var\(--bg-primary\) 76%, transparent\)\s*;/);
  assert.match(base, /color:\s*var\(--text-muted\)\s*;/);
  const hover = ruleBody(CSS, HOVER);
  assert.match(hover, /color:\s*var\(--text-primary\)\s*;/);
  assert.match(hover, /border-color:\s*var\(--border\)\s*;/);
});

test('reduced motion cancels only the new tween, keeping the authored paint', () => {
  const blocks = reducedMotionBlocks(CSS);
  const guards = blocks.filter((block) => /\.plexisuite-open-tab\b/.test(block));
  assert.equal(guards.length, 1, 'exactly one reduced-motion rule must target the link');
  assert.match(guards[0], /transition:\s*none\s*;/);
  assert.doesNotMatch(guards[0], /\b(?:background|color|border-color|width|height|transform|opacity)\s*:/,
    'the guard must cancel motion only');

  // No unconditional `transition: none` may leak outside reduced-motion blocks.
  let withoutGuards = CSS;
  for (const block of blocks) withoutGuards = withoutGuards.replace(block, '');
  assert.doesNotMatch(withoutGuards, /\.plexisuite-open-tab[\s\S]{0,200}?transition:\s*none\s*;/);
});
