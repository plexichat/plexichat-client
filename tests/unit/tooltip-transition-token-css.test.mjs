/**
 * Tooltip transition -- motion-token consistency regression.
 *
 * `.tooltip` in components/tooltips.css hard-coded
 * `transition: opacity 0.2s ease;`, an exact duplicate of the `--transition`
 * motion token (`0.2s ease`) defined in base/variables.css. The rule now binds
 * to `var(--transition)`, preserving the exact duration and easing in every
 * theme while following the central motion token.
 *
 * Scalar/attribute source-text assertions only -- no happy-dom, no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/components/tooltips.css');
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, '');
const vars = read('../../src/css/base/variables.css');

/** Declaration body of an exact selector (brace-balanced, comments gone). */
function ruleBody(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS rule: ${selector}`);
}

test('the audited literal duplicated an existing motion token (non-vacuity)', () => {
    assert.match(vars, /--transition:\s*0\.2s ease\s*;/,
        '--transition token value is exactly 0.2s ease, the replaced literal');
    assert.doesNotMatch(cssRaw, /transition:\s*opacity 0\.2s ease\s*;/,
        'the hard-coded duplicate is no longer in the tooltip rule');
});

test('.tooltip opacity transition binds to --transition', () => {
    const body = ruleBody('.tooltip');
    assert.match(body, /transition:\s*opacity var\(--transition\)\s*;/,
        'opacity fade uses the motion token');
    assert.equal((body.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(body, /transition\s*:\s*[^;]*\b(?:ease|cubic-bezier)/i,
        'no hard-coded timing function remains on the rule');
});

test('tooltip affordances and reveal state are unchanged', () => {
    const body = ruleBody('.tooltip');
    assert.match(body, /opacity:\s*0\s*;/, 'initial hidden state unchanged');
    assert.match(body, /pointer-events:\s*none\s*;/, 'pointer-events cue unchanged');
    assert.match(css, /\.tooltip\.visible\s*\{[^}]*opacity:\s*1\s*;/,
        'visible state still reveals the tooltip');
    assert.match(body, /box-shadow:\s*var\(--shadow-base\)\s*;/,
        'elevated surface unchanged');
});
