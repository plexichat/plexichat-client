/**
 * `.plexiscribe-mailmerge-input` border token guard.
 *
 * --border-subtle is declared on :root as an alias of --border, and --border is
 * re-declared in every [data-theme] block of base/variables.css. The
 * rgb(255 255 255 / 0.1) fallback on this input could never resolve: the token
 * always wins. Binding the hairline to the bare token removes dead code without
 * changing the computed appearance in any theme.
 *
 * Stylesheets are read from the committed HEAD tree with git show. String and
 * scalar assertions only: no DOM is built and no parsed object is deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const gitDir = resolve(repo, '.git');
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function committed(rel) {
  return execFileSync(
    'git',
    ['--git-dir=' + gitDir, '--work-tree=' + repo, 'show', `HEAD:${rel}`],
    { cwd: repo, encoding: 'utf8', env },
  );
}

const css = committed('src/css/features/plexiscribe.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = committed('src/css/base/variables.css');

function ruleBlock(source, selector) {
  const marker = `${selector} {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.ok(open !== -1 && close > open, `unbalanced CSS block: ${selector}`);
  return source.slice(open + 1, close);
}

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('--border-subtle is an always-defined theme-aware alias of --border', () => {
  assert.match(variables, /--border-subtle:\s*var\(--border\)\s*;/);
  assert.match(variables, /:root\s*\{[\s\S]*?--border:\s*oklch\(/);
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

test('.plexiscribe-mailmerge-input border uses the bare --border-subtle token', () => {
  const block = ruleBlock(css, '.plexiscribe-mailmerge-input');
  assert.match(block, /border:\s*1px solid var\(--border-subtle\)\s*;/);
  assert.doesNotMatch(block, /var\(--border-subtle\s*,/);
  assert.doesNotMatch(block, /rgb\(255\s+255\s+255\s*\/\s*0\.1\)/);
});

test('the mailmerge input keeps its size and radius declarations', () => {
  const block = ruleBlock(css, '.plexiscribe-mailmerge-input');
  assert.match(block, /width:\s*100%\s*;/);
  assert.match(block, /box-sizing:\s*border-box\s*;/);
  assert.match(block, /border-radius:\s*6px\s*;/);
});
