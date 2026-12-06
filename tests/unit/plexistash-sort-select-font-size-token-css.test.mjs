/**
 * The PlexiStash sort control rendered its label at a bare `font-size: 11px`.
 * That literal exactly duplicated the --text-2xs type token declared in
 * base/variables.css as 0.6875rem (11px at the 16px root). Replacing it with
 * the token preserves the computed size in every theme: the typography scale
 * lives once in :root and no theme redeclares --text-2xs.
 *
 * Scalar string/attribute assertions only - no happy-dom DOM deep-diff.
 * CSS is read from committed HEAD blobs with git cat-file (working-tree edits
 * are deliberately ignored).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const env = { ...process.env };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[key];
const root = fileURLToPath(new URL('../../', import.meta.url));

function headBlob(path) {
  return execFileSync(
    'git',
    ['--git-dir=.git', '--work-tree=.', 'cat-file', '-p', `HEAD:${path}`],
    { cwd: root, env, encoding: 'utf8' },
  );
}

const CSS = headBlob('src/css/suite/plexistash.css').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = headBlob('src/css/base/variables.css');
const THEME = headBlob('src/css/themes/next.css');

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

test('sort-select font size uses the --text-2xs type token', () => {
  const sel = blockFor('.plexistash-sort-select');
  assert.match(sel, /font-size:\s*var\(--text-2xs\)\s*;/, 'sort control uses the 11px micro type token');
  assert.doesNotMatch(sel, /font-size:\s*\d+px\s*;/, 'no hard-coded pixel font size remains');
});

test('the token preserves the original computed 11px size', () => {
  assert.match(TOKENS, /--text-2xs:\s*0\.6875rem\s*;/, '--text-2xs resolves to 11px at the 16px root');
  const decls = TOKENS.match(/--text-2xs\s*:/g) || [];
  assert.equal(decls.length, 1, 'single root declaration of the size token');
});

test('no theme redeclares the size token', () => {
  assert.doesNotMatch(THEME, /--text-2xs\s*:/, 'theme leaves the size scale untouched');
});

test('sort-select layout declarations are unchanged', () => {
  const sel = blockFor('.plexistash-sort-select');
  for (const decl of [
    /min-height:\s*28px\s*;/,
    /max-width:\s*130px\s*;/,
    /border:\s*1px solid var\(--border\)\s*;/,
    /border-radius:\s*var\(--radius-sm\)\s*;/,
    /background:\s*var\(--bg-primary\)\s*;/,
    /color:\s*var\(--text-secondary\)\s*;/,
  ]) {
    assert.match(sel, decl, `original declaration preserved: ${decl}`);
  }
});
