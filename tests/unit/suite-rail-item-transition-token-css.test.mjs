/**
 * Suite-rail item transition -- motion-token consistency regression.
 *
 * `.suite-rail-item` in layout/suite-shell.css hard-coded
 * `background-color 0.12s ease, color 0.12s ease;`, an exact duplicate of the
 * `--dur-fast` motion token (120ms = 0.12s) defined in base/variables.css. The
 * rule now binds to var(--dur-fast), preserving the exact 120ms timing and the
 * `ease` timing function. The blanket reduced-motion guard in this sheet
 * (`.suite-frame *` => transition: none) is unchanged.
 *
 * Scalar/attribute source-text assertions only -- no happy-dom, no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const cssRaw = read('../../src/css/layout/suite-shell.css');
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

test('the audited literal duplicated an existing duration token (non-vacuity)', () => {
    assert.match(vars, /--dur-fast:\s*120ms\s*;/,
        '--dur-fast token is exactly 120ms, the replaced literal (0.12s)');
    assert.doesNotMatch(cssRaw, /background-color\s+0\.12s\s+ease\s*,\s*color\s+0\.12s\s+ease\s*;/,
        'the hard-coded duration literal is no longer in the suite-rail-item rule');
});

test('.suite-rail-item background/color transition binds to --dur-fast', () => {
    const body = ruleBody('.suite-rail-item');
    assert.match(
        body,
        /transition:\s*background-color\s+var\(--dur-fast\)\s+ease\s*,\s*color\s+var\(--dur-fast\)\s+ease\s*;/,
        'both hover fades use the duration token with the original ease function',
    );
    assert.equal((body.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(body, /transition\s*:\s*[^;]*\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
});

test('timing and reduced-motion guard are preserved', () => {
    const body = ruleBody('.suite-rail-item');
    assert.match(body, /background:\s*transparent\s*;/, 'initial backdrop unchanged');
    assert.match(body, /color:\s*var\(--text-muted\)\s*;/, 'initial ink unchanged');
    assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.suite-frame\s+\*[\s\S]*?transition:\s*none\s*!important/,
        'blanket reduced-motion transition guard still present');
});
