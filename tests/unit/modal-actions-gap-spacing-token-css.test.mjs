/**
 * `.modal-actions` hard-coded `gap: 12px` exactly duplicated the `--space-3`
 * token (12px) declared unconditionally in base/variables.css, while the
 * sibling `margin-top` in the same rule was already tokenized. Bind the gap
 * to the bare token: computed appearance is unchanged in every theme because
 * no theme block overrides --space-3.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file`, so a
 * concurrently staged or stale working-tree copy cannot mask the audited
 * change. Scalar CSS/text assertions only -- no happy-dom DOM diffs.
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

const css = readHead('src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const SELECTOR = '.modal-actions';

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

const actions = ruleBody(css, SELECTOR);

test('--space-3 is defined unconditionally as 12px in the base token block', () => {
    assert.match(tokens, /--space-3:\s*12px\s*;/, '--space-3 resolves to 12px');
});

test('no theme block overrides --space-3 (appearance preserved across themes)', () => {
    const overrides = [...tokens.matchAll(/--space-3\s*:/g)];
    assert.equal(overrides.length, 1, 'exactly one --space-3 declaration (the :root one)');
});

test('.modal-actions gap binds to the bare --space-3 token', () => {
    assert.match(actions, /gap:\s*var\(--space-3\)\s*;/, 'gap uses the 12px theme spacing token');
    assert.doesNotMatch(actions, /gap:\s*12px\s*;/, 'the hard-coded 12px gap is gone');
});

test('appearance and the rest of the rule are preserved', () => {
    assert.match(actions, /display:\s*flex\s*;/, 'display unchanged');
    assert.match(actions, /justify-content:\s*flex-end\s*;/, 'alignment unchanged');
    assert.match(actions, /margin-top:\s*var\(--space-lg\)\s*;/, 'sibling margin token unchanged');
    assert.equal((actions.match(/gap\s*:/g) || []).length, 1, 'one gap declaration');
    const m = /--space-3:\s*(\d+)px\s*;/.exec(tokens);
    assert.ok(m, '--space-3 is a px length');
    assert.equal(Number(m[1]), 12, 'computed gap is the same 12px');
});
