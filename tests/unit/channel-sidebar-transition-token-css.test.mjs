/**
 * `.channel-sidebar` width/transform tween -- motion-token consistency regression.
 *
 * `.channel-sidebar` in layout/sidebar.css hard-coded
 * `transition: width 0.3s ease, transform 0.3s ease;`, an exact duplicate of the
 * `--transition-slow: 0.3s ease` motion token defined in base/variables.css. It
 * now binds both tweens to `var(--transition-slow)`. Computed timing is
 * unchanged, sidebar geometry is untouched, and the global
 * prefers-reduced-motion clamp in base/reset.css is preserved.
 *
 * Stylesheets are read from the committed HEAD blobs via `git cat-file`, so a
 * concurrently staged/stale working-tree copy cannot mask the audited change.
 * String/scalar stylesheet assertions only -- no happy-dom DOM deep diff.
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
const git = (...args) => execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + ROOT, ...args], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024, env: GIT_ENV,
});
const readHead = (p) => git('cat-file', 'blob', `HEAD:${p}`);

const cssRaw = readHead('src/css/layout/sidebar.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = readHead('src/css/base/variables.css');
const reset = readHead('src/css/base/reset.css');
const SELECTOR = '.channel-sidebar';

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

const sidebar = ruleBody(css, SELECTOR);

test('the audited literals duplicated --transition-slow (non-vacuity)', () => {
    assert.match(tokens, /--transition-slow:\s*0\.3s\s+ease\s*;/,
        '--transition-slow is exactly 0.3s ease, the replaced literal');
    assert.doesNotMatch(sidebar, /0\.3s\s+ease/,
        'the hard-coded duplicate is gone from the committed rule');
    assert.doesNotMatch(sidebar, /\bwidth\s+0\.3s\b|\btransform\s+0\.3s\b/,
        'no per-property literal duration remains');
});

test('.channel-sidebar binds width and transform tweens to --transition-slow', () => {
    assert.match(sidebar,
        /transition:\s*width\s+var\(--transition-slow\),\s*transform\s+var\(--transition-slow\)\s*;/,
        'both tweens use the slow motion token');
    assert.equal((sidebar.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(sidebar, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(sidebar, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing and sidebar geometry are preserved', () => {
    const m = /--transition-slow:\s*([\d.]+)s\s+(ease)\s*;/.exec(tokens);
    assert.ok(m, '--transition-slow must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.3, 'computed duration is still 0.3s');
    assert.equal(m[2], 'ease', 'the ease timing function is unchanged');
    assert.match(sidebar, /width:\s*var\(--channel-sidebar-width\)\s*;/,
        'expanded width variable is untouched');
    assert.match(sidebar, /border-(?:right|inline-end):\s*1px solid var\(--border\)\s*;/,
        'border/geometry untouched');
    assert.match(css, /\.channel-sidebar\.compact[\s\S]*?width:\s*var\(--channel-sidebar-compact-width\)\s*;/,
        'compact-mode geometry unchanged');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
