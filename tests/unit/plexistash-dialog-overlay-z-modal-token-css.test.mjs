/**
 * PlexiStash dialog overlay z-index token regression.
 *
 * `.plexistash-dialog-overlay` hard-coded `z-index: 1000`, which exactly
 * duplicates the shared `--z-modal: 1000` token in base/variables.css. The
 * literal is replaced by the token: the computed stacking value is unchanged,
 * and no theme redefines the token, so the order is identical in every theme.
 * String/scalar assertions only; all CSS is read from committed git blobs via
 * `git cat-file`. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GIT_DIR = '/root/code-plexichat/plexichat-client/.git';
const WORK_TREE = '/root/code-plexichat/plexichat-client';
const REF = process.env.UI188_CSS_REF || 'HEAD';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(args) {
  return execFileSync(
    'git',
    [`--git-dir=${GIT_DIR}`, `--work-tree=${WORK_TREE}`, ...args],
    { encoding: 'utf8', env },
  );
}
function cat(path) {
  return git(['cat-file', '-p', `${REF}:${path}`]);
}
function ruleFor(source, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
  assert.ok(match, `${selector} not found`);
  const open = match.index + match[0].length - 1;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  throw new Error(`unbalanced block for ${selector}`);
}

const tokens = cat('src/css/base/variables.css');
const plexistash = cat('src/css/suite/plexistash.css');
const overlay = ruleFor(plexistash, '.plexistash-dialog-overlay');

test('--z-modal token resolves to 1000', () => {
  const m = /--z-modal:\s*(\d+)\s*;/.exec(tokens);
  assert.ok(m, 'variables.css must define --z-modal');
  assert.equal(Number(m[1]), 1000, '--z-modal must still be 1000');
});

test('overlay uses --z-modal instead of the hard-coded 1000', () => {
  assert.match(
    overlay,
    /z-index:\s*var\(--z-modal\)\s*;/,
    'overlay z-index must use the --z-modal token',
  );
  assert.equal(
    /z-index:\s*1000\s*;/.test(overlay),
    false,
    'the hard-coded 1000 literal must be gone from the overlay',
  );
});

test('no theme redefines --z-modal, so stacking order is theme-invariant', () => {
  const cssFiles = git(['ls-tree', '-r', '--name-only', REF])
    .trim()
    .split('\n')
    .filter((p) => p.endsWith('.css'));
  let defs = 0;
  for (const f of cssFiles) {
    if (/--z-modal\s*:/.test(cat(f))) defs += 1;
  }
  assert.equal(defs, 1, '--z-modal must be defined exactly once, in base/variables.css');
});
