/**
 * `.plexiscribe-review-row` dead white-alpha fallback guard.
 *
 * --border-subtle is declared once on :root as an alias of --border, and
 * --border is re-declared in every theme, so the
 * `var(--border-subtle, rgb(255 255 255 / 0.08))` fallback in this separator
 * could never win. Binding the hairline to the bare token keeps the computed
 * value identical in every theme.
 *
 * CSS is read from the committed HEAD blob (not the working tree) so decoys
 * cannot affect the assertions. Scalar/string assertions only; no happy-dom,
 * no DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${ROOT}`,
        'cat-file', 'blob', `HEAD:${relPath}`,
    ], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 });
}

const css = committedBlob('src/css/features/plexiscribe.css');
const variables = committedBlob('src/css/base/variables.css');

function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', at);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced rule: ${selector}`);
    return plain.slice(open + 1, close);
}

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

test('--border-subtle is an always-defined alias of --border', () => {
    assert.match(variables, /:root\s*\{[\s\S]*?--border-subtle:\s*var\(--border\)\s*;/);
    assert.doesNotMatch(variables, /--border-subtle:\s*(rgb|oklch|#)/);
});

test('--border is re-declared in every theme, so the white fallback is unreachable', () => {
    for (const theme of THEMES) {
        const at = variables.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = variables.indexOf('{', at);
        const close = variables.indexOf('}', open);
        assert.match(variables.slice(open + 1, close), /--border:\s*oklch\(/, `${theme} must define --border`);
    }
});

test('.plexiscribe-review-row separator binds to the bare --border-subtle token', () => {
    assert.match(blockFor(css, '.plexiscribe-review-row'), /border-bottom:\s*1px solid var\(--border-subtle\)\s*;/);
});

test('no dead white-alpha fallback remains on that separator', () => {
    const block = blockFor(css, '.plexiscribe-review-row');
    assert.doesNotMatch(block, /var\(--border-subtle\s*,/);
    assert.doesNotMatch(block, /rgb\(\s*255\s+255\s+255\s*\/\s*0\.08\s*\)/);
});

test('locked sibling divider fallback is untouched (exactly one case changed)', () => {
    assert.match(blockFor(css, '.plexiscribe-proof-row'), /var\(--border-subtle,/);
});
