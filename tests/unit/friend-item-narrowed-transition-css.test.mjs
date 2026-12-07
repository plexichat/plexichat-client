/**
 * Friend-list rows are painted once per relationship by friends/lists/*.js
 * and re-rendered whenever the friends / requests / blocked lists refresh.
 * The base rule used the shorthand `transition: var(--transition)`; because
 * `--transition: 0.2s ease` carries no property component, that shorthand
 * resolves to `transition: all 0.2s ease` and tweens every property on a
 * long, frequently re-rendered list, including layout-affecting ones.
 *
 * The committed rule now names the three properties this component actually
 * animates: background (hover / active / request wash), color (self active)
 * and box-shadow (focus ring / request accent bar). Computed timing is
 * unchanged: every property still uses the shared 0.2s ease --transition
 * token. Stylesheet text is read from committed HEAD blobs with `git
 * cat-file`, so a staged or stale working-tree copy cannot mask the change.
 * Scalar/string assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GIT_ENV = { ...process.env };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete GIT_ENV[key];
const readHead = (p) => execFileSync('git', ['cat-file', 'blob', `HEAD:${p}`], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});

const css = readHead('src/css/features/friends.css').replace(/\/\*[\s\S]*?\*\//g, '');
const vars = readHead('src/css/base/variables.css');
const reset = readHead('src/css/base/reset.css');

/** Brace-balanced declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} rule not found in committed CSS`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated rule');
}

const row = ruleBody(css, '.friend-item');
const decl = (/\btransition\s*:\s*([^;]+)\s*;/.exec(row) || [])[1];

test('friend rows no longer use the implicit-all shorthand', () => {
    assert.ok(decl, '.friend-item must declare a transition');
    assert.equal((row.match(/transition\s*:/g) || []).length, 1,
        'exactly one transition declaration on the row');
    assert.doesNotMatch(decl, /\ball\b/, 'no implicit/all property remains');
    assert.match(vars, /--transition:\s*0\.2s\s+ease\s*;/,
        '--transition resolves to the original 0.2s ease');
});

test('explicit list covers every property the row actually animates', () => {
    for (const prop of ['background', 'color', 'box-shadow']) {
        assert.match(decl,
            new RegExp(`(?:^|,)\\s*${prop}\\s+var\\(--transition\\)`),
            `${prop} is still tweened with the shared token`);
    }
    assert.match(ruleBody(css, '.friend-item:hover'), /background\s*:/,
        'hover background cue preserved');
    assert.match(ruleBody(css, '.friend-item.self-item.active'), /color\s*:/,
        'selected-row ink cue preserved');
    assert.match(ruleBody(css, '.friend-item:focus-visible'), /box-shadow\s*:/,
        'keyboard focus ring preserved');
});

test('no layout-affecting property is animated and no literal timing remains', () => {
    assert.doesNotMatch(decl,
        /\b(width|height|padding|margin|font-size|gap|flex|top|left|right|bottom|border-width|inset|display|position)\b/i,
        'the narrowed list is paint-only');
    assert.doesNotMatch(row, /\b\d+(?:\.\d+)?(?:ms|s)\b/i, 'no hard-coded duration');
    assert.doesNotMatch(row, /cubic-bezier\s*\(/, 'no hard-coded easing');
});

test('reduced-motion clamp and row geometry cues are intact', () => {
    assert.match(reset, /@media\s*\(prefers-reduced-motion:\s*reduce\)/,
        'global reduced-motion guard present');
    assert.match(reset, /transition-duration:\s*0\.01ms\s*!important/,
        'blanket transition cancellation present');
    assert.match(row, /display:\s*flex\s*;/, 'row layout preserved');
    assert.match(row, /padding:\s*10px\s+12px\s*;/, 'row padding preserved');
});
