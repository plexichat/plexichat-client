/**
 * `.plexiscribe-popover` dead white-alpha fallback guard.
 *
 * --border-subtle is declared once on :root as an alias of --border, and
 * --border is re-declared on :root plus every [data-theme] block in
 * base/variables.css. The popover's
 * `var(--border-subtle, rgb(255 255 255 / 0.08))` fallback could therefore
 * never win in any theme: binding the hairline to the bare token leaves the
 * computed value identical everywhere while dropping dead code.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file` (the
 * committed tree is authoritative and working-tree decoys are ignored).
 * Static string/scalar assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');
const REF = process.env.UI174_CSS_REF || 'HEAD';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 });
}

const css = committedBlob('src/css/features/plexiscribe.css');
const variables = committedBlob('src/css/base/variables.css');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated rule: ${selector}`);
}

test('--border-subtle is an always-defined alias of --border', () => {
    assert.match(variables, /:root\s*\{[\s\S]*?--border-subtle:\s*var\(--border\)\s*;/);
    assert.doesNotMatch(variables, /--border-subtle:\s*(rgb|oklch|#)/);
});

test('--border is re-declared on :root and every theme, so the fallback is unreachable', () => {
    assert.match(variables, /:root\s*\{[\s\S]*?--border:\s*oklch\(/);
    for (const theme of THEMES) {
        const at = variables.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = variables.indexOf('{', at);
        const close = variables.indexOf('}', open);
        assert.match(variables.slice(open + 1, close), /--border:\s*oklch\(/, `${theme} must define --border`);
    }
});

test('.plexiscribe-popover border binds to the bare --border-subtle token', () => {
    const block = blockFor(css, '.plexiscribe-popover');
    assert.match(block, /border:\s*1px solid var\(--border-subtle\)\s*;/);
});

test('no dead white-alpha fallback remains on the popover border', () => {
    const block = blockFor(css, '.plexiscribe-popover');
    assert.doesNotMatch(block, /var\(--border-subtle\s*,/);
    assert.doesNotMatch(block, /rgb\(\s*255\s+255\s+255\s*\/\s*0\.08\s*\)/);
    assert.doesNotMatch(block, /255\s*,?\s*255\s*,?\s*255/);
});

test('the popover keeps its paint and geometry declarations unchanged', () => {
    const block = blockFor(css, '.plexiscribe-popover');
    assert.match(block, /position:\s*fixed\s*;/);
    assert.match(block, /width:\s*320px\s*;/);
    assert.match(block, /border:\s*1px solid\b/);
    assert.match(block, /border-radius:\s*10px\s*;/);
    assert.match(block, /background:\s*var\(--surface-1,\s*#1c1c24\)/);
});
