/**
 * `.avatar-initials` carried a raw `font-weight: 600`, which exactly
 * duplicates the value of the existing --weight-semibold token. No theme
 * redefines that token, so binding the declaration to it is
 * appearance-preserving in every theme while removing a magic number from
 * the component layer.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file`, so a
 * stale or concurrently staged working-tree copy cannot mask the audited
 * change. String/scalar stylesheet assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GD = fileURLToPath(new URL('../../.git', import.meta.url));
const GIT_ENV = { ...process.env };
delete GIT_ENV.GIT_DIR;
delete GIT_ENV.GIT_WORK_TREE;
delete GIT_ENV.GIT_INDEX_FILE;
const git = (...args) => execFileSync('git', [`--git-dir=${GD}`, `--work-tree=${ROOT}`, ...args], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});
const readHead = (p) => git('cat-file', 'blob', `HEAD:${p}`);

const CSS_PATH = 'src/css/components/avatars.css';
const TOKEN_PATH = 'src/css/base/variables.css';
const SELECTOR = '.avatar-initials';

const css = readHead(CSS_PATH).replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead(TOKEN_PATH);

/** Brace-balanced declaration body of the exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

const initials = ruleBody(css, SELECTOR);

test('--weight-semibold is the existing 600 token', () => {
    assert.match(tokens, /--weight-semibold:\s*600\s*;/);
    assert.doesNotMatch(tokens, /--weight-semibold:\s*var\(/);
});

test('no committed stylesheet redefines the weight token (theme-invariant)', () => {
    const files = git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'src/css/')
        .split('\n')
        .filter((p) => p.endsWith('.css') && p !== TOKEN_PATH);
    assert.ok(files.length > 0, 'expected CSS blobs in the committed tree');
    for (const path of files) {
        assert.doesNotMatch(
            readHead(path),
            /--weight-semibold\s*:/,
            `${path} must not override --weight-semibold`,
        );
    }
});

test('.avatar-initials binds its weight to --weight-semibold', () => {
    assert.match(initials, /font-weight:\s*var\(--weight-semibold\)\s*;/);
    assert.doesNotMatch(initials, /font-weight:\s*600\s*;/);
    assert.equal(
        (initials.match(/font-weight\s*:/g) || []).length, 1,
        'exactly one weight declaration in the rule',
    );
});

test('the remainder of the avatar-initials rule is unchanged', () => {
    assert.match(initials, /font-size:\s*var\(--text-xs\)\s*;/);
    assert.match(initials, /color:\s*var\(--color-primary-contrast\)\s*;/);
    assert.match(initials, /text-transform:\s*uppercase\s*;/);
    assert.match(initials, /line-height:\s*1\s*;/);
});

test('computed weight is still exactly 600', () => {
    const m = /--weight-semibold:\s*(\d+)\s*;/.exec(tokens);
    assert.ok(m, 'semibold token is numeric');
    assert.equal(Number(m[1]), 600, 'token matches the literal it replaced');
});
