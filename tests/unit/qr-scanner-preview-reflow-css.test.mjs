/**
 * WCAG 1.4.10 reflow guard for the Add Friend QR scanner preview.
 *
 * `#qr-scanner-preview` is a `.qr-scanner-preview` square inside
 * `.qr-scanner-container` (16px padding), which lives in the Add Friend
 * dialog: a `.modal-content` that is 90% of the viewport wide (max 440px),
 * 24px padded and 1px bordered, with `contain: layout paint`.
 *
 * The preview used to be a fixed 280x280 box. At the 320px CSS width
 * produced by 400% zoom the modal content box is 238px and the scanner
 * wrapper leaves only 206px, so the square overflowed by 74px and forced a
 * horizontal scrollbar inside the clipped modal; it already overflowed on
 * ordinary 375px phones (255.5px available). Size it from the available
 * width (`min(280px, 100%)`) and keep the square with `aspect-ratio`, so
 * the 280px desktop box is unchanged.
 *
 * Reads the stylesheets and tokens directly -- scalar assertions only, no
 * DOM and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const friends = strip(read('../../src/css/features/friends.css'));
const modals = strip(read('../../src/css/components/modals.css'));
const variables = read('../../src/css/base/variables.css');

/** Declaration block for an exact selector (comments already stripped). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

function tokenPx(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    let value = match[1].trim();
    if (value.startsWith('var(')) {
        const inner = value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2);
        return tokenPx(inner);
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

const preview = blockFor(friends, '.qr-scanner-preview');
const scanner = blockFor(friends, '.qr-scanner-container');
const modal = blockFor(modals, '.modal-content');

test('the scanner preview is still a square media frame', () => {
    assert.match(preview, /overflow:\s*hidden\b/, 'camera frame still clips the video');
    assert.match(preview, /position:\s*relative\b/, 'overlay stays anchored to the frame');
    assert.match(blockFor(friends, '.qr-scanner-preview video'), /object-fit:\s*cover\b/,
        'the camera feed still fills the frame');
    assert.match(blockFor(friends, '.qr-scanner-overlay'), /inset:\s*0\b/,
        'the scan overlay still covers the frame');
});

test('the desktop 280px square is kept as the cap', () => {
    assert.match(preview, /width:\s*min\(280px,\s*100%\)\s*;/,
        'width is capped at the original 280px but may shrink to the container');
    assert.match(preview, /aspect-ratio:\s*1\s*;/, 'the frame stays square when it shrinks');
    assert.match(preview, /height:\s*auto\s*;/, 'no fixed height may outlive the reduced width');
    assert.doesNotMatch(preview, /height:\s*280px\s*;/);
});

test('the 320px modal content box cannot fit the old fixed square', () => {
    assert.match(modal, /width:\s*90%\s*;/);
    assert.match(modal, /padding:\s*var\(--space-lg\)\s*;/);

    const viewport = 320;
    const modalWidth = 0.9 * viewport; // 288px
    assert.ok(modalWidth <= 440, 'the 440px cap does not apply at 320px');
    const modalContent = modalWidth - 2 * 1 - 2 * tokenPx('space-lg'); // 238px
    const scannerContent = modalContent - 2 * tokenPx('space-md'); // 206px
    assert.equal(modalContent, 238);
    assert.equal(scannerContent, 206);
    assert.ok(280 > scannerContent,
        'the old 280px square overflowed the scanner wrapper at 320px');
    assert.ok(scannerContent > 200,
        'the 200px scan frame still fits inside the shrunk preview at 320px');
});

test('the scanner wrapper keeps its token padding', () => {
    assert.match(scanner, /padding:\s*var\(--space-md\)\s*;/);
    assert.match(scanner, /align-items:\s*center\b/);
});
