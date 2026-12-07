/**
 * `.mobile-overlay` fade-in transition -- motion-token consistency regression.
 *
 * `.mobile-overlay` in layout/user-panel.css hard-coded
 * `transition: opacity 0.3s ease;`, an exact duplicate of the
 * `--transition-slow: 0.3s ease` motion token defined in base/variables.css.
 * It now binds to `var(--transition-slow)`. Computed timing is unchanged, the
 * hidden-to-visible opacity states are untouched, and the global
 * prefers-reduced-motion clamp in base/reset.css is preserved.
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
const cssRaw = readHead('src/css/layout/user-panel.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const reset = readHead('src/css/base/reset.css');
const SELECTOR = '.mobile-overlay';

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

const overlay = ruleBody(css, SELECTOR);

test('the audited literal duplicated the --transition-slow token (non-vacuity)', () => {
    assert.match(tokens, /--transition-slow:\s*0\.3s\s+ease\s*;/,
        '--transition-slow is exactly 0.3s ease, the replaced literal');
    assert.doesNotMatch(cssRaw, /transition:\s*opacity\s+0\.3s\s+ease\s*;/,
        'the hard-coded duplicate is gone from the committed stylesheet');
});

test('.mobile-overlay binds its opacity fade to --transition-slow', () => {
    assert.match(overlay, /transition:\s*opacity\s+var\(--transition-slow\)\s*;/,
        'the fade uses the slow motion token');
    assert.equal((overlay.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(overlay, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(overlay, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing and overlay states are preserved', () => {
    const m = /--transition-slow:\s*([\d.]+)s\s+(ease)\s*;/.exec(tokens);
    assert.ok(m, '--transition-slow must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.3, 'computed duration is still 0.3s');
    assert.equal(m[2], 'ease', 'the ease timing function is unchanged');
    assert.match(overlay, /opacity:\s*0\s*;/, 'initial hidden opacity unchanged');
    assert.match(css, /\.mobile-overlay\.visible[\s\S]*?\.mobile-overlay\.active[\s\S]*?opacity:\s*1\s*;/,
        'visible/active states still reveal the overlay');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
