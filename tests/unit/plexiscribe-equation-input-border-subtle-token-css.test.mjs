/**
 * `.plexiscribe-equation-input` border token guard.
 *
 * --border-subtle is declared on :root as an alias of --border, and --border
 * is redeclared in every [data-theme] block, so the old
 * rgb(255 255 255 / 0.1) fallback could never resolve. Binding the 1px border
 * to the bare token removes dead code with no computed-value change.
 *
 * Stylesheets are read from the committed tree (git show HEAD:path) so the
 * assertions target authoritative content, not a churning worktree.
 * String/scalar assertions only -- no DOM, no happy-dom deep-diff.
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

test('.plexiscribe-equation-input border uses the bare --border-subtle token', () => {
    const block = ruleBlock(css, '.plexiscribe-equation-input');
    assert.match(block, /border:\s*1px solid var\(--border-subtle\)\s*;/);
    assert.doesNotMatch(block, /var\(--border-subtle\s*,/);
    assert.doesNotMatch(block, /rgb\(255\s+255\s+255\s*\/\s*0\.1\)/);
});
