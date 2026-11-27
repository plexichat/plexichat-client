/**
 * CSS guard for inline equations mounted by plexiscribe/equations.js.
 *
 * renderEquation()/equationTokenHtml() insert `.plexiscribe-equation` spans
 * (with `.plexiscribe-equation-frac` / `.plexiscribe-equation-sqrt` helpers)
 * into the editor page. Those classes had no CSS rule in the tree, so a
 * fraction's numerator and denominator ran together in the body text and a
 * radical had no overline. This asserts the minimal structural rules exist.
 *
 * Scalar string/attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/plexiscribe.css', import.meta.url)),
    'utf8',
);
const JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/plexiscribe/equations.js', import.meta.url)),
    'utf8',
);

const EQ = '.plexiscribe-editor .plexiscribe-equation';
const FRAC = `${EQ}-frac`;
const RAD = `${EQ}-sqrt .rad`;
const SELECTORS = [EQ, FRAC, `${FRAC} .num`, `${FRAC} .den`, RAD];

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('inline equation spans are bounded and use the editor ink token', () => {
    const block = blockFor(EQ);
    assert.match(block, /display:\s*inline-block\b/, 'equation is a bounded inline box');
    assert.match(block, /color:\s*var\(--bg-tertiary\)\s*;/, 'ink matches the surrounding editor text');
});

test('fractions stack numerator over denominator with a bar', () => {
    const frac = blockFor(FRAC);
    assert.match(frac, /display:\s*inline-flex\b/, 'fraction parts are laid out together');
    assert.match(frac, /flex-direction:\s*column\b/, 'numerator sits over denominator');

    const num = blockFor(`${FRAC} .num`);
    assert.match(num, /border-bottom:\s*1px solid var\(--bg-tertiary\)/, 'fraction bar separates the parts');

    const den = blockFor(`${FRAC} .den`);
    assert.match(den, /padding:\s*0 2px/, 'denominator has breathing room');
});

test('radicals draw an overline over the radicand', () => {
    assert.match(blockFor(RAD), /border-top:\s*1px solid var\(--bg-tertiary\)/, 'radical overline is drawn');
});

test('the styled classes are emitted by live JS (non-vacuity)', () => {
    assert.match(JS, /class="plexiscribe-equation"/, 'wrapper span is emitted');
    assert.match(JS, /class="plexiscribe-equation-frac"/, 'fraction helper is emitted');
    assert.match(JS, /class="plexiscribe-equation-sqrt"/, 'radical helper is emitted');
});

test('the new rules introduce no hard-coded colours', () => {
    for (const selector of SELECTORS) {
        assert.doesNotMatch(blockFor(selector), /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
    }
});
