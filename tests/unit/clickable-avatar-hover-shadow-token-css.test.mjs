/**
 * Clickable-avatar hover elevation — token-consistency regression.
 *
 * `.clickable-avatar:hover` in components/avatars.css inlined
 * `box-shadow: 0 2px 8px rgb(0, 0, 0, 0.3)`, an exact duplicate of the
 * `--shadow-base` design token (`0 2px 8px var(--shadow-color)`, with
 * --shadow-color 0.3 in dark themes and 0.08 in light). The literal pinned
 * the dark elevation in every theme; the rule now binds to --shadow-base.
 *
 * Scalar/attribute source-text assertions only — no happy-dom, no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/components/avatars.css');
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

test('the audited literal was a real duplicate (non-vacuity)', () => {
    assert.match(cssRaw, /0 2px 8px rgb\(0, 0, 0, 0\.3\)/,
        'the exact --shadow-base duplicate was recorded in the source');
});

test('clickable avatar hover binds its elevation to --shadow-base', () => {
    const body = ruleBody('.clickable-avatar:hover');
    assert.match(body, /box-shadow:\s*var\(--shadow-base\)\s*;/,
        'hover shadow uses the elevation token');
    assert.equal((body.match(/box-shadow\s*:/g) || []).length, 1,
        'one elevation declaration, not a stacked literal');
    assert.doesNotMatch(body, /box-shadow\s*:\s*[^;]*\brgba?\(/i,
        'no hard-coded shadow colour on the hover state');
});

test('the hover keeps its non-colour cue and base affordances', () => {
    const body = ruleBody('.clickable-avatar:hover');
    assert.match(body, /transform:\s*scale\(1\.1\)\s*;/,
        'scale cue survives forced-colors where shadows are dropped');
    const base = ruleBody('.clickable-avatar');
    assert.match(base, /transition:[^;]*box-shadow/, 'transition is unchanged');
    assert.match(base, /cursor:\s*pointer\s*;/, 'pointer affordance unchanged');
});

test('--shadow-base is an existing theme-aware token matching the old literal', () => {
    assert.match(vars, /--shadow-base:\s*0 2px 8px var\(--shadow-color\)\s*;/,
        'token reproduces the old geometry and colour');
    assert.match(vars, /--shadow-color:\s*rgb\(0, 0, 0, 0\.3\)\s*;/,
        'dark --shadow-color matches the replaced literal exactly');
    assert.match(vars, /--shadow-color:\s*rgb\(0, 0, 0, 0\.08\)\s*;/,
        'light theme overrides --shadow-color, which the hover now follows');
});
