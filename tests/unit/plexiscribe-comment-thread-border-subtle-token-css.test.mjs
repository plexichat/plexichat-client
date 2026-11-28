/**
 * Guard for the `.plexiscribe-comment-thread` divider hairline.
 *
 * `--border-subtle` is declared on :root as an alias of the theme-aware
 * `--border`, and `--border` is redeclared by every theme. The literal
 * `rgb(255 255 255 / 0.08)` fallback therefore never fired; binding the rule
 * to the bare token removes dead code with no visual change.
 *
 * String/scalar assertions only. CSS is read from the committed HEAD blob,
 * never from the working tree (which may contain decoys).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const REPO = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;
const gitArgs = [`--git-dir=${REPO}/.git`, `--work-tree=${REPO}`];

function committedBlob(path) {
  return execFileSync('git', [...gitArgs, 'cat-file', 'blob', `HEAD:${path}`], {
    env,
    encoding: 'utf8',
  });
}

const css = committedBlob('src/css/features/plexiscribe.css');
const variables = committedBlob('src/css/base/variables.css');

function blockFor(selector) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const marker = `${selector} {`;
  const start = plain.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
  return plain.slice(open + 1, close);
}

test('--border-subtle is an always-defined, theme-aware alias of --border', () => {
  assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
  assert.match(variables, /\[data-theme="dark"\]/);
  assert.match(variables, /\[data-theme="light"\]/);
});

test('.plexiscribe-comment-thread divider uses the bare --border-subtle token', () => {
  const block = blockFor('.plexiscribe-comment-thread');
  const border = block.match(/border-bottom:\s*1px solid[^;]*;/);
  assert.ok(border, 'expected a 1px solid bottom border declaration');
  assert.match(border[0], /border-bottom:\s*1px solid var\(--border-subtle\)\s*;/);
  assert.doesNotMatch(border[0], /var\(--border-subtle\s*,/, 'no dead white-alpha fallback');
  assert.doesNotMatch(border[0], /rgb\(/, 'no hardcoded color remains on the border');
});

test('the dead literal fallback is gone from the committed divider rule', () => {
  const block = blockFor('.plexiscribe-comment-thread');
  assert.doesNotMatch(block, /255\s*255\s*255/, 'no white-alpha fallback literal');
});
