/**
 * QR code image radius token guard.
 *
 * `.qr-code-image` carried a hard-coded `border-radius: 4px`, an exact
 * duplicate of `--radius-sm: 4px` from base/variables.css. The token is
 * declared once on :root and no theme overrides it, so binding the image to
 * `var(--radius-sm)` keeps the identical 4px geometry in every theme while
 * moving the corner radius onto the shared design scale.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file` (the
 * committed tree is authoritative; working-tree edits are ignored).
 * Static string/scalar assertions only - no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');
const REF = process.env.UI179_CSS_REF || 'HEAD';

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

const css = committedBlob('src/css/features/channels.css');
const variables = committedBlob('src/css/base/variables.css');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Declaration body of the first exact `selector { ... }` rule (depth aware). */
function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS rule: ${selector}`);
}

test('QR code image radius comes from the shared small-radius token', () => {
    const block = blockFor(css, '.qr-code-image');
    assert.match(
        block,
        /border-radius:\s*var\(--radius-sm\)\s*;/,
        'QR image radius must use the --radius-sm token',
    );
});

test('QR code image drops the duplicated 4px literal', () => {
    const block = blockFor(css, '.qr-code-image');
    assert.doesNotMatch(
        block,
        /border-radius:\s*4px\s*;/,
        'the hard-coded 4px that duplicated the token must be gone',
    );
});

test('--radius-sm preserves the 4px geometry in every theme', () => {
    const defs = variables.match(/--radius-sm\s*:/g) || [];
    assert.equal(defs.length, 1, '--radius-sm must be defined exactly once (on :root only)');
    const rootOpen = variables.indexOf(':root {');
    assert.notEqual(rootOpen, -1, 'missing :root block');
    const rootClose = variables.indexOf('}', rootOpen);
    assert.match(
        variables.slice(rootOpen, rootClose),
        /--radius-sm:\s*4px\s*;/,
        'the single :root definition must keep the exact pre-existing 4px radius',
    );
    for (const theme of THEMES) {
        const at = variables.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = variables.indexOf('{', at);
        const close = variables.indexOf('}', open);
        assert.doesNotMatch(
            variables.slice(open + 1, close),
            /--radius-sm\s*:/,
            `${theme} must not override the radius token`,
        );
    }
});

test('QR code image box geometry is unchanged', () => {
    const block = blockFor(css, '.qr-code-image');
    assert.match(block, /width:\s*150px\s*;/, 'image width unchanged');
    assert.match(block, /height:\s*150px\s*;/, 'image height unchanged');
});
