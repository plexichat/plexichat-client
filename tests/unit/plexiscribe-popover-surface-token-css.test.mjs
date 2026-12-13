/**
 * `.plexiscribe-popover` unthemed surface guard.
 *
 * The popover (features/plexiscribe.css) paints its floating surface with
 * `var(--surface-1, #1c1c24)`, but --surface-1 was never declared anywhere in
 * the cascade. Every other colour token flips for the light theme, so the
 * popover kept the near-black fallback while --text-primary became
 * near-black ink: its title, empty state and symbol buttons were unreadable
 * on a white page. Alias --surface-1 to the canonical elevated surface
 * exactly like the existing --surface-2 / --surface-elevated / --surface
 * aliases in base/variables.css, so the popover follows each theme instead
 * of a dark literal.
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
const REF = process.env.UI_MENUS_CSS_REF || 'HEAD';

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

test('--surface-1 is declared once on :root as a theme-following alias', () => {
    const root = blockFor(variables, ':root');
    assert.match(root, /--surface-1:\s*var\(--bg-elevated\)\s*;/);
    assert.doesNotMatch(root, /--surface-1:\s*(?:#|rgb|oklch|hsl)/,
        'the popover surface must not be pinned to a literal colour');
    assert.equal((variables.match(/--surface-1\s*:/g) || []).length, 1,
        'one declaration keeps every consumer on the same alias');
});

test('--bg-elevated is re-declared per theme, so the alias flips with them', () => {
    assert.match(blockFor(variables, ':root'), /--bg-elevated:\s*oklch\(/);
    for (const theme of THEMES) {
        const block = blockFor(variables, `[data-theme="${theme}"]`);
        assert.match(block, /--bg-elevated:\s*oklch\(/, `${theme} must define --bg-elevated`);
    }
});

test('the light theme gives the alias a light elevated surface', () => {
    const light = blockFor(variables, '[data-theme="light"]');
    assert.match(light, /--bg-elevated:\s*oklch\(100% 0 0deg\)/);
    assert.match(light, /--text-primary:\s*oklch\(15% 0 0deg\)/);
});

test('the popover still reads the token instead of a hard-coded surface', () => {
    const block = blockFor(css, '.plexiscribe-popover');
    assert.match(block, /background:\s*var\(--surface-1\b/);
});
