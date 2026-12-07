/**
 * Suite rail transition -- motion-token consistency regression.
 *
 * `.suite-rail` in layout/suite-shell.css hard-coded
 * `transition: width 180ms ease, padding 180ms ease;`, duplicating the
 * `--dur` duration token (180ms) defined in base/variables.css. The rule now
 * binds both durations to var(--dur), preserving the exact 180ms timing and
 * the `ease` timing function. The blanket reduced-motion guard in this sheet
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

/** Declaration body of the balanced `{ ... }` enclosing a declaration. */
function enclosingBody(literal) {
    const at = css.indexOf(literal);
    assert.notEqual(at, -1, `missing declaration: ${literal}`);
    const open = css.lastIndexOf('{', at);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

test('the audited literal duplicated an existing duration token (non-vacuity)', () => {
    assert.match(vars, /--dur:\s*180ms\s*;/,
        '--dur is exactly 180ms, the replaced literal');
    assert.doesNotMatch(cssRaw,
        /transition:\s*width\s+180ms\s+ease\s*,\s*padding\s+180ms\s+ease\s*;/,
        'the hard-coded 180ms duplicate is gone from the suite rail rule');
});

test('.suite-rail width/padding transition binds to --dur', () => {
    const body = enclosingBody('transition: width var(--dur) ease');
    assert.match(body,
        /transition:\s*width\s+var\(--dur\)\s+ease\s*,\s*padding\s+var\(--dur\)\s+ease\s*;/,
        'both rail tweens use the duration token with the original ease');
    assert.equal((body.match(/transition\s*:/g) || []).length, 1,
        'one transition declaration, not a stacked literal');
    assert.doesNotMatch(body, /transition\s*:\s*[^;]*\b\d+(?:\.\d+)?(?:ms|s)\b/i,
        'no hard-coded duration remains on the rule');
});

test('timing and reduced-motion guard are preserved', () => {
    assert.match(css,
        /@media\s*\(width\s*<=\s*600px\)\s*\{[\s\S]*?\.suite-rail\s*\{[^}]*transition:\s*width\s+var\(--dur\)/,
        'the rail transition still lives in the narrow breakpoint');
    assert.match(css,
        /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.suite-frame\s+\*[\s\S]*?transition:\s*none\s*!important/,
        'blanket reduced-motion transition guard still present');
});
