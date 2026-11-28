/**
 * Reduced-motion scroll guard for the message-history scroll viewport.
 *
 * `.messages-container` (layout/main-content.css) is the vertical scroll
 * viewport and declares `scroll-behavior: smooth` for programmatic jumps,
 * but it had no local prefers-reduced-motion guard. A scoped local rule sets
 * `scroll-behavior: auto` under reduce; normal-mode smooth scrolling is
 * untouched. Scalar stylesheet text assertions only - no happy-dom DOM diff.
 * CSS is read from committed HEAD blobs (the working tree may hold decoys).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const REF = process.env.UI225_CSS_REF || 'HEAD';
const CSS_PATH = 'src/css/layout/main-content.css';
const RESET_PATH = 'src/css/base/reset.css';
const SELECTOR = '.messages-container';

function committedBlob(relPath) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return execFileSync('git', [
    `--git-dir=${GIT_DIR}`,
    `--work-tree=${REPO_ROOT}`,
    'cat-file', 'blob', `${REF}:${relPath}`,
  ], { cwd: REPO_ROOT, encoding: 'utf8', env });
}

const CSS = committedBlob(CSS_PATH);

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
  const open = source.indexOf('{', from);
  assert.ok(open !== -1, 'expected an opening brace');
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  assert.fail('unterminated block');
}

function ruleBody(source, literal) {
  const at = source.indexOf(literal);
  assert.ok(at !== -1, `expected a rule starting with \`${literal}\``);
  return blockBody(source, at);
}

function reducedMotionBlocks(source) {
  const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)/g;
  const blocks = [];
  let match;
  while ((match = re.exec(source))) blocks.push(blockBody(source, match.index));
  return blocks;
}

test('message history keeps smooth scrolling as the normal-mode scroll viewport', () => {
  const base = ruleBody(CSS, `${SELECTOR} {`);
  assert.match(base, /overflow-y:\s*auto\s*;/, 'the viewport still scrolls vertically');
  assert.match(base, /scroll-behavior:\s*smooth\s*;/,
    'normal-mode programmatic scrolling stays smooth');
});

test('a scoped local reduced-motion guard sets scroll-behavior to auto', () => {
  const blocks = reducedMotionBlocks(CSS);
  const guards = blocks.filter((block) => block.includes(SELECTOR));
  assert.equal(guards.length, 1,
    'exactly one prefers-reduced-motion rule must target .messages-container');
  assert.match(guards[0], /\.messages-container\s*\{[^}]*scroll-behavior:\s*auto\s*;/);
});

test('the guard changes only scroll-behavior, not geometry or ink', () => {
  const guards = reducedMotionBlocks(CSS).filter((block) => block.includes(SELECTOR));
  assert.equal(guards.length, 1);
  const declarations = guards[0].match(/[a-z-]+\s*:/g) || [];
  assert.equal(declarations.length, 1, 'the guard declares only scroll-behavior');
  assert.doesNotMatch(guards[0],
    /\b(?:overflow|padding|margin|background|color|border|display|height|width)\s*:/);
});

test('the global reduced-motion backstop in reset.css is left intact', () => {
  const reset = committedBlob(RESET_PATH);
  assert.match(reset,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?scroll-behavior:\s*auto\s*!important\s*;/);
});
