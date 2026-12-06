/**
 * `.data-export-timeline-step` border token guard.
 *
 * --border is declared on :root and re-declared in every [data-theme] block in
 * base/variables.css, so a `var(--border, rgb(255, 255, 255, 0.1))` fallback
 * could never resolve: the token always wins. The white hairline was dead code.
 * Binding the 1px border to the bare token leaves the computed value identical
 * in every theme.
 *
 * Stylesheets are read from the committed HEAD blobs via `git cat-file`; the
 * committed tree is authoritative. Scalar/string assertions only — no
 * happy-dom DOM is built and no parsed objects are deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const ENV = { ...process.env };
delete ENV.GIT_DIR;
delete ENV.GIT_WORK_TREE;
delete ENV.GIT_INDEX_FILE;

const committed = (path) =>
    execFileSync('git', ['-C', ROOT, 'cat-file', 'blob', `HEAD:${path}`], {
        encoding: 'utf8',
        env: ENV,
    });

const settings = committed('src/css/features/settings.css');
const variables = committed('src/css/base/variables.css');

const THEMES = ['dark', 'light', 'midnight', 'abyss', 'forest', 'ocean', 'sunset', 'nord'];

function blockFor(src, selector) {
    const plain = src.replace(/\/\*[\s\S]*?\*\//g, '');
    const at = plain.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `missing rule: ${selector}`);
    const open = plain.indexOf('{', at);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced rule: ${selector}`);
    return plain.slice(open + 1, close);
}

test('--border is defined on :root', () => {
    assert.match(variables, /:root\s*\{[\s\S]*?--border:\s*oklch\(/);
});

test('--border is re-declared in every theme, so the white fallback is unreachable', () => {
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

test('.data-export-timeline-step binds its 1px border to the bare --border token', () => {
    const block = blockFor(settings, '.data-export-timeline-step');
    assert.match(block, /border:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(block, /var\(--border\s*,[^)]*rgb\(/);
    assert.doesNotMatch(block, /255,\s*255,\s*255,\s*0\.1/);
});

test('exactly one case changed: sibling export hairlines stay on the bare token', () => {
    assert.match(blockFor(settings, '.data-export-item'), /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(blockFor(settings, '.data-export-intro'), /border:\s*1px solid var\(--border\)\s*;/);
});
