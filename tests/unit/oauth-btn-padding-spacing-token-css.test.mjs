/**
 * `.oauth-btn` carried `padding: 12px 16px`, which exactly duplicates the
 * existing --space-3 (12px) and --space-4 (16px) tokens on the numeric
 * spacing scale. No committed stylesheet redefines either token, so binding
 * the shorthand to them is geometry-preserving in every theme.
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

const CSS_PATH = 'src/css/components/cards.css';
const TOKEN_PATH = 'src/css/base/variables.css';
const SELECTOR = '.oauth-btn';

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

const oauth = ruleBody(css, SELECTOR);

test('--space-3 and --space-4 are the existing 12px/16px tokens', () => {
    assert.match(tokens, /--space-3:\s*12px\s*;/);
    assert.match(tokens, /--space-4:\s*16px\s*;/);
    assert.doesNotMatch(tokens, /--space-3:\s*var\(/);
    assert.doesNotMatch(tokens, /--space-4:\s*var\(/);
});

test('no committed stylesheet redefines the spacing tokens (theme-invariant)', () => {
    const files = git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'src/css/')
        .split('\n')
        .filter((p) => p.endsWith('.css') && p !== TOKEN_PATH);
    assert.ok(files.length > 0, 'expected CSS blobs in the committed tree');
    for (const path of files) {
        const body = readHead(path);
        assert.doesNotMatch(body, /--space-3\s*:/, `${path} must not override --space-3`);
        assert.doesNotMatch(body, /--space-4\s*:/, `${path} must not override --space-4`);
    }
});

test('.oauth-btn binds its padding to the spacing tokens', () => {
    assert.match(oauth, /padding:\s*var\(--space-3\)\s+var\(--space-4\)\s*;/);
    assert.doesNotMatch(oauth, /padding:\s*12px\s+16px\s*;/);
    assert.equal(
        (oauth.match(/padding\s*:/g) || []).length, 1,
        'exactly one padding declaration in the rule',
    );
});

test('resolved padding is still exactly 12px 16px', () => {
    const value = /padding:\s*([^;]+)\s*;/.exec(oauth)[1].trim();
    const resolve = (v) => v.replace(/var\(--space-([0-9]+)\)/g, (_m, n) => {
        const match = new RegExp(`--space-${n}:\\s*([^;]+);`).exec(tokens);
        assert.ok(match, `missing --space-${n} token`);
        return match[1].trim();
    });
    assert.equal(resolve(value), '12px 16px');
});

test('the rest of the oauth button rule is unchanged', () => {
    assert.match(oauth, /display:\s*flex\s*;/);
    assert.match(oauth, /gap:\s*12px\s*;/);
    assert.match(oauth, /border-radius:\s*var\(--sq-sm\)\s*;/);
    assert.match(oauth, /font-weight:\s*500\s*;/);
    assert.match(oauth, /font-size:\s*var\(--text-sm\)\s*;/);
});
