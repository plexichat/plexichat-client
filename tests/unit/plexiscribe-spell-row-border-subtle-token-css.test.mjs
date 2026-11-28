/**
 * Guard for the `.plexiscribe-spell-row` divider hairline.
 *
 * --border-subtle is declared on :root as an alias of the theme-aware
 * --border, and --border is redeclared by every theme. The literal
 * `rgb(255 255 255 / 0.06)` fallback could never resolve, so binding the
 * 1px top border to the bare token leaves the computed value unchanged.
 *
 * String/scalar assertions only. CSS is read from the committed HEAD blob,
 * never from the working tree (which may contain decoys). No DOM is built.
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

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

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
  assert.match(variables, /:root\s*\{[\s\S]*?--border-subtle:\s*var\(--border\)\s*;/);
  for (const theme of THEMES) {
    const at = variables.indexOf(`[data-theme="${theme}"] {`);
    assert.notEqual(at, -1, `missing theme block: ${theme}`);
    const open = variables.indexOf('{', at);
    const close = variables.indexOf('}', open);
    assert.match(
      variables.slice(open + 1, close),
      /--border:\s*oklch\(/,
      `${theme} must define --border`,
    );
  }
});

test('.plexiscribe-spell-row divider consumes the bare --border-subtle token', () => {
  const block = blockFor('.plexiscribe-spell-row');
  const border = block.match(/border-top:\s*1px solid[^;]*;/);
  assert.ok(border, 'expected a 1px solid top border declaration');
  assert.match(border[0], /border-top:\s*1px solid var\(--border-subtle\)\s*;/);
  assert.doesNotMatch(border[0], /var\(--border-subtle\s*,/, 'no dead white-alpha fallback');
  assert.doesNotMatch(block, /255\s*255\s*255/, 'no white-alpha fallback literal remains');
});

test('the change is isolated: the locked proof-row separator is untouched', () => {
  assert.match(blockFor('.plexiscribe-proof-row'), /var\(--border-subtle,/);
});
