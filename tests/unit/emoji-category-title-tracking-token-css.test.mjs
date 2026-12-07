/**
 * Regression: `.emoji-category-title` is the small uppercase label above each
 * emoji category. It carried a hard-coded `letter-spacing: 0.08em`, an exact
 * duplicate of the shared `--tracking-caps` token in base/variables.css. Use
 * the token instead; it resolves to the same 0.08em at :root and no committed
 * theme overrides it, so the painted result is unchanged.
 *
 * CSS is read from the committed HEAD blob via git cat-file. String/scalar
 * assertions only — no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const REF = process.env.UI226_CSS_REF || 'HEAD';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: REPO_ROOT, encoding: 'utf8', env });
}

const css = committedBlob('src/css/components/emoji-picker.css');
const variables = committedBlob('src/css/base/variables.css');

/** Body of the balanced `{ ... }` block for an exact selector prelude. */
function ruleBody(source, selector) {
    const marker = `${selector} {`;
    const at = source.indexOf(marker);
    assert.notEqual(at, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for ${selector}`);
}

test('--tracking-caps is the shared 0.08em caps-tracking token', () => {
    assert.match(variables, /--tracking-caps:\s*0\.08em\s*;/);
    assert.doesNotMatch(variables, /--tracking-caps:\s*var\(/);
});

test('.emoji-category-title takes caps tracking from the token', () => {
    const body = ruleBody(css, '.emoji-category-title');
    assert.match(body, /letter-spacing:\s*var\(--tracking-caps\)\s*;/);
    assert.doesNotMatch(body, /letter-spacing:\s*0\.08em\s*;/);
    // Appearance: the surrounding caps/heading treatment is untouched.
    assert.match(body, /text-transform:\s*uppercase\s*;/);
    assert.match(body, /font-size:\s*var\(--text-2xs\)\s*;/);
});

test('no hard-coded 0.08em letter-spacing remains in the committed stylesheet', () => {
    assert.doesNotMatch(css, /letter-spacing:\s*0\.08em\s*;/);
});
