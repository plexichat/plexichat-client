/**
 * `.status-icon` color tween -- motion-token consistency regression.
 *
 * `.status-icon` in features/messages.css hard-coded
 * `transition: color 0.2s ease;`, an exact duplicate of the
 * `--transition: 0.2s ease` motion token defined in base/variables.css.
 * It now binds to `var(--transition)`. Computed timing is unchanged, the
 * hidden/ink states are untouched, and the global prefers-reduced-motion
 * clamp in base/reset.css is preserved. No local reduced-motion guard
 * existed for this selector, so none was removed.
 *
 * Stylesheets are read from the committed tree (HEAD), so a concurrently
 * staged/stale working-tree copy cannot mask the audited change.
 * String/scalar stylesheet assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const GIT_ENV = { ...process.env };
delete GIT_ENV.GIT_DIR;
delete GIT_ENV.GIT_WORK_TREE;
delete GIT_ENV.GIT_INDEX_FILE;
const readHead = (p) => execFileSync('git', ['show', `HEAD:${p}`], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});
const cssRaw = readHead('src/css/features/messages.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const reset = readHead('src/css/base/reset.css');
const SELECTOR = '.status-icon';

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

const icon = ruleBody(css, SELECTOR);

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(tokens, /--transition:\s*0\.2s\s+ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(icon, /transition:\s*color\s+0\.2s\s+ease\s*;/,
        'the hard-coded duplicate is gone from the .status-icon rule');
});

test('.status-icon binds its color tween to --transition', () => {
    assert.match(icon, /transition:\s*color\s+var\(--transition\)\s*;/,
        'the color tween uses the motion token');
    assert.equal((icon.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(icon, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(icon, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing and icon states are preserved', () => {
    const m = /--transition:\s*([\d.]+)s\s+(ease)\s*;/.exec(tokens);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
    assert.equal(m[2], 'ease', 'the ease timing function is unchanged');
    assert.match(css, /\.status-icon\.sent\s*\{/, 'sent state intact');
    assert.match(css, /\.status-icon\.delivered\s*\{/, 'delivered state intact');
    assert.match(css, /\.status-icon\.read\s*\{/, 'read state intact');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
