/**
 * `.plexiscribe-editor` border-box sizing guard.
 *
 * The editor is a contenteditable control sized `width: 100%` with a
 * `max-width: 210mm` cap, 30mm horizontal padding and a 1px border. Its
 * sibling inputs in plexiscribe.css (equation, mail merge, form and
 * comment-reply) all declare `box-sizing: border-box` explicitly, so their
 * padding and border stay inside their 100% width. The editor was the one
 * control in that family with no declaration of its own: outside the global
 * `*` reset its padding and border pushed the page past its container.
 * Declaring border-box explicitly keeps the committed geometry in every
 * context and does not change the appearance under the global reset.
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

function ruleBlock(source, selector) {
  const marker = `${selector} {`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  assert.ok(open !== -1 && close > open, `unbalanced CSS block: ${selector}`);
  return source.slice(open + 1, close);
}

const css = committed('src/css/features/plexiscribe.css').replace(/\/\*[\s\S]*?\*\//g, '');
const SIBLINGS = [
  '.plexiscribe-equation-input',
  '.plexiscribe-mailmerge-input',
  '.plexiscribe-form-input',
  '.plexiscribe-comment-reply-input',
];

test('sibling PlexiScribe controls declare border-box explicitly', () => {
  for (const selector of SIBLINGS) {
    const block = ruleBlock(css, selector);
    assert.match(block, /width:\s*100%\s*;/);
    assert.match(block, /box-sizing:\s*border-box\s*;/, `${selector} must stay border-box`);
  }
});

test('.plexiscribe-editor is a 100%-wide control with padding and a border', () => {
  const block = ruleBlock(css, '.plexiscribe-editor');
  assert.match(block, /width:\s*100%\s*;/);
  assert.match(block, /max-width:\s*210mm\s*;/);
  assert.match(block, /padding:\s*25\.4mm 30mm\s*;/);
  assert.match(block, /border:\s*1px solid var\(--text-primary\)\s*;/);
});

test('.plexiscribe-editor declares border-box so padding stays inside the page', () => {
  const block = ruleBlock(css, '.plexiscribe-editor');
  assert.match(block, /box-sizing:\s*border-box\s*;/);
  assert.equal((block.match(/box-sizing:/g) || []).length, 1);
});

test('the global reset still supplies border-box for the rest of the tree', () => {
  assert.match(committed('src/css/base/reset.css'), /\*\s*\{[\s\S]*?box-sizing:\s*border-box\s*;/);
});
