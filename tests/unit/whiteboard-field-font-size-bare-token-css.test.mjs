/**
 * `.whiteboard-field` declared `font-size: var(--text-xs, 12px)`. The
 * --text-xs token is defined unconditionally in the base token block of
 * base/variables.css, so the 12px fallback could never fire: the computed
 * font size was always the token. Bind the declaration to the bare token.
 * Computed appearance is unchanged (0.75rem == 12px at the default root size,
 * and the token won in every theme either way).
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file`, so a
 * concurrently staged or stale working-tree copy cannot mask the audited
 * change. String/scalar stylesheet assertions only -- no happy-dom DOM diffs.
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

const css = readHead('src/css/features/whiteboard.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const SELECTOR = '.whiteboard-field';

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

const field = ruleBody(css, SELECTOR);

test('--text-xs is defined in the base token block, so the old fallback was dead', () => {
    assert.match(tokens, /--text-xs:\s*0\.75rem\s*;/,
        '--text-xs is defined unconditionally in the base token block');
});

test('.whiteboard-field font-size binds to the bare --text-xs token', () => {
    assert.match(field, /font-size:\s*var\(--text-xs\)\s*;/,
        'font-size uses the bare token');
    assert.doesNotMatch(field, /var\(--text-xs\s*,/,
        'the dead 12px fallback is gone');
});

test('appearance and the rest of the rule are preserved', () => {
    assert.match(field, /display:\s*inline-flex\s*;/, 'display unchanged');
    assert.match(field, /align-items:\s*center\s*;/, 'align-items unchanged');
    assert.match(field, /color:\s*var\(--text-secondary\)\s*;/, 'ink token unchanged');
    assert.equal((field.match(/font-size\s*:/g) || []).length, 1, 'one font-size declaration');
    const m = /--text-xs:\s*([\d.]+)rem\s*;/.exec(tokens);
    assert.ok(m, '--text-xs is a rem length');
    assert.equal(Number(m[1]) * 16, 12, 'computed size is the same 12px at the default root');
});
