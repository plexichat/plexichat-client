/**
 * `.plexisum-builder-criteria` carried a hard-coded `min-height: 24px`, an
 * exact duplicate of the `--space-6: 24px` token declared in
 * base/variables.css, while the sibling `gap` in the very same rule was
 * already bound to the spacing scale (`var(--space-xs)`). Bind the one
 * remaining size literal to that bare token: computed geometry stays at 24px
 * in every theme because no theme block overrides --space-6.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file` (the
 * committed tree is authoritative; a concurrently staged or stale
 * working-tree copy cannot mask the audited change). Static string/scalar
 * assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');
const REF = process.env.UI189_CSS_REF || 'HEAD';

/** Read a blob from the committed tree, never from the working tree. */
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

const css = committedBlob('src/css/suite/plexisum.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = committedBlob('src/css/base/variables.css');

const SELECTOR = '.plexisum-builder-criteria';
const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

/** Brace-balanced declaration body of the exact `selector { ... }` rule. */
function blockFor(src, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(src);
    assert.ok(match, `${selector} rule not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

const block = blockFor(css, SELECTOR);

test('--space-6 is defined once, unconditionally, as 24px', () => {
    const defs = variables.match(/--space-6\s*:/g) || [];
    assert.equal(defs.length, 1, 'exactly one --space-6 declaration (the :root one)');
    const m = /--space-6:\s*(\d+)px\s*;/.exec(variables);
    assert.ok(m, '--space-6 must be a px length');
    assert.equal(Number(m[1]), 24, 'preserves the exact pre-existing 24px size');
});

test('no theme overrides --space-6 (geometry preserved across themes)', () => {
    for (const theme of THEMES) {
        const at = variables.indexOf(`[data-theme="${theme}"] {`);
        assert.notEqual(at, -1, `missing theme block: ${theme}`);
        const open = variables.indexOf('{', at);
        const close = variables.indexOf('}', open);
        assert.doesNotMatch(
            variables.slice(open + 1, close),
            /--space-6\s*:/,
            `${theme} must not override the 24px spacing token`,
        );
    }
});

test('.plexisum-builder-criteria min-height binds to the bare --space-6 token', () => {
    assert.match(
        block,
        /min-height:\s*var\(--space-6\)\s*;/,
        'min-height must use the shared 24px spacing token',
    );
    assert.doesNotMatch(
        block,
        /min-height:\s*24px\s*;/,
        'the hard-coded 24px that duplicated the token must be gone',
    );
    assert.equal((block.match(/min-height\s*:/g) || []).length, 1, 'one min-height declaration');
});

test('the rest of the rule is unchanged', () => {
    assert.match(block, /display:\s*flex\s*;/, 'display unchanged');
    assert.match(block, /flex-wrap:\s*wrap\s*;/, 'wrap unchanged');
    assert.match(block, /gap:\s*var\(--space-xs\)\s*;/, 'sibling gap token unchanged');
    assert.match(block, /align-items:\s*center\s*;/, 'alignment unchanged');
});
