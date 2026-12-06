/**
 * `.attachment-actions-overlay` (features/messages.css) opacity tween --
 * motion-token consistency regression.
 *
 * The rule hard-coded `transition: opacity 0.2s ease;`, an exact duplicate of
 * the `--transition: 0.2s ease` motion token defined in base/variables.css. It
 * now binds to `var(--transition)`. Computed timing is unchanged (0.2s ease),
 * the tweened property (`opacity`), the initial hidden state and the hover /
 * keyboard-focus reveal rules are untouched, and the global
 * prefers-reduced-motion clamp in base/reset.css is left intact. There is no
 * local reduced-motion guard for this selector, so none was removed.
 *
 * Stylesheets are read from the committed tree (HEAD), so a concurrently
 * staged or stale working-tree copy cannot mask the audited change.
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
const SELECTOR = '.attachment-actions-overlay';

/** Brace-balanced declaration body of an exact `selector { ... }` rule. */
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

test('the audited literal duplicated the --transition token (non-vacuity)', () => {
    assert.match(tokens, /--transition:\s*0\.2s\s+ease\s*;/,
        '--transition is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(overlay, /transition:\s*opacity\s+0\.2s\s+ease\s*;/,
        'the hard-coded duplicate is gone from the overlay rule');
});

test('attachment-actions-overlay binds its opacity tween to --transition', () => {
    assert.match(overlay, /transition:\s*opacity\s+var\(--transition\)\s*;/,
        'the opacity tween uses the motion token');
    assert.equal((overlay.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(overlay, /\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
    assert.doesNotMatch(overlay, /\bcubic-bezier\s*\(/, 'no hard-coded easing on the rule');
});

test('computed timing, tweened property and reveal states are preserved', () => {
    const m = /--transition:\s*([\d.]+)s\s+(ease)\s*;/.exec(tokens);
    assert.ok(m, '--transition must resolve to seconds + ease');
    assert.equal(Number(m[1]), 0.2, 'computed duration is still 0.2s');
    assert.equal(m[2], 'ease', 'the ease timing function is unchanged');
    assert.match(overlay, /opacity:\s*0\s*;/, 'overlay still starts hidden');
    assert.match(css, /\.attachment-image:hover\s+\.attachment-actions-overlay/,
        'hover reveal selector intact');
    assert.match(css, /\.attachment-image:focus-within\s+\.attachment-actions-overlay/,
        'keyboard-focus reveal selector intact');
    const reveal = /\.attachment-image:hover[\s\S]*?\{\s*([^}]*)\}/.exec(css);
    assert.ok(reveal, 'reveal rule must exist');
    assert.match(reveal[1], /opacity:\s*1\s*;/, 'reveal still makes the overlay visible');
});

test('the global reduced-motion guard is intact', () => {
    assert.match(reset,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?transition-duration:\s*0\.01ms\s*!important\s*;/,
        'blanket reduced-motion transition cancellation still present');
});
