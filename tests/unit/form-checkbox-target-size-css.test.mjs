/**
 * Checkbox target size guard.
 *
 * The shared `.checkbox-group` checkbox was sized 18x18px in both
 * inputs.css and helpers.css (the later cascade layer), below the
 * WCAG 2.5.8 AA minimum target size of 24x24 CSS px. String/scalar
 * assertions only - no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const inputs = read('../../src/css/components/inputs.css');
const helpers = read('../../src/css/utilities/helpers.css');

/** Declaration block for an exact selector, with comments stripped. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

function pxValue(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9]+(?:\\.[0-9]+)?)px\\s*;`));
    assert.notEqual(match, null, `missing ${property} in checkbox rule`);
    return Number(match[1]);
}

const SELECTOR = '.checkbox-group input[type="checkbox"]';

test('checkbox-group inputs are at least 24x24px in inputs.css', () => {
    const block = blockFor(inputs, SELECTOR);
    assert.ok(pxValue(block, 'width') >= 24, 'width must be >= 24px');
    assert.ok(pxValue(block, 'height') >= 24, 'height must be >= 24px');
    assert.equal(pxValue(block, 'min-width'), 24);
    assert.equal(pxValue(block, 'min-height'), 24);
    assert.match(block, /flex-shrink:\s*0\s*;/);
});

test('the later helpers.css layer does not re-shrink the checkbox', () => {
    const block = blockFor(helpers, SELECTOR);
    assert.ok(pxValue(block, 'width') >= 24, 'width must be >= 24px');
    assert.ok(pxValue(block, 'height') >= 24, 'height must be >= 24px');
    assert.equal(pxValue(block, 'min-width'), 24);
    assert.equal(pxValue(block, 'min-height'), 24);
    assert.match(block, /flex-shrink:\s*0\s*;/);
    assert.doesNotMatch(block, /18px/);
});
