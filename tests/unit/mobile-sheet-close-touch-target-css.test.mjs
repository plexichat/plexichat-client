/**
 * 44px coarse-pointer touch-target guard for the mobile servers sheet's
 * dismiss control.
 *
 * `.mobile-sheet-close` is the only on-screen way to dismiss the servers
 * bottom-sheet. The repo documents a 44px minimum for mobile touch targets
 * (src/css/components/README.md) and enforces that floor under
 * `@media (hover: none) and (pointer: coarse)` for the header icon buttons,
 * modal close and toast dismiss controls. The sheet's Close button was sized
 * 40px x 40px - below that floor - so it was an easy-to-miss tap on a phone.
 * Keep both dimensions at or above 44px.
 *
 * Scalar string/attribute assertions only: reads the stylesheet directly,
 * no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

/** Numeric px value of a named dimension declaration in a CSS block. */
function pxDimension(block, property) {
    const match = new RegExp(`(?:^|[;\\s])${property}:\\s*(\\d+(?:\\.\\d+)?)px\\s*;`).exec(block);
    assert.ok(match, `${property} must be an explicit px length`);
    return Number(match[1]);
}

test('the sheet Close control meets the 44px coarse-pointer touch floor', () => {
    const close = blockFor('.mobile-sheet-close');
    assert.ok(pxDimension(close, 'width') >= 44, 'Close tap target width >= 44px');
    assert.ok(pxDimension(close, 'height') >= 44, 'Close tap target height >= 44px');
});

test('the Close control keeps its paint and shape declarations', () => {
    const close = blockFor('.mobile-sheet-close');
    assert.match(close, /border:\s*none\s*;/, 'border unchanged');
    assert.match(close, /border-radius:\s*999px\s*;/, 'pill shape unchanged');
    assert.match(close, /background:\s*var\(--bg-hover\)\s*;/, 'surface token unchanged');
    assert.match(close, /color:\s*var\(--text-secondary\)\s*;/, 'ink token unchanged');
});
