/**
 * Overlay scroll chaining: modal and dialog scroll regions must contain
 * overscroll.
 *
 * `.modal-content` (the fallback scroll box for body-less cards),
 * `.modal .modal-content.modal-content-has-body > .modal-body` (the sole
 * scroll region once a body exists) and `.pcx-dialog-body` all scroll, but
 * none of them set `overscroll-behavior`. At their scroll boundary the
 * gesture chained to the page behind the open overlay: the covered document
 * scrolled / rubber-banded under the scrim, which is most visible on touch
 * devices - iOS momentum keeps the page moving even with the mobile shell's
 * `overflow: hidden`, because overflow on the body does not cancel an
 * in-flight momentum scroll. Sibling overlay scrollports (for example
 * `.mobile-sheet-body` in utilities/responsive.css) already contain their
 * chain, so the dialogs were the outliers.
 *
 * `overscroll-behavior: contain` stops propagation at the scrollport without
 * disabling local bounce or touching any visual declaration.
 *
 * Scalar CSS-text assertions only - no DOM construction, no happy-dom diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');
const responsive = read('../../src/css/utilities/responsive.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

const FRAME = '.modal .modal-content.modal-content-has-body';
const REGIONS = [
    [css, '.modal-content'],
    [css, `${FRAME} > .modal-body`],
    [css, '.pcx-dialog-body'],
];

test('every audited region really is a scrollport (non-vacuity)', () => {
    for (const [source, selector] of REGIONS) {
        assert.match(blockFor(source, selector), /overflow-y:\s*auto\s*;/,
            `${selector} must scroll, otherwise containment is meaningless`);
    }
});

test('a sibling overlay scrollport already contains its chain (precedent)', () => {
    assert.match(blockFor(responsive, '.mobile-sheet-body'), /overscroll-behavior:\s*contain\s*;/,
        'the mobile servers sheet body contains its chain');
});

test('modal and dialog scroll regions contain overscroll', () => {
    for (const [source, selector] of REGIONS) {
        const block = blockFor(source, selector);
        assert.match(block, /overscroll-behavior:\s*contain\s*;/,
            `${selector} must not chain its scroll to the page behind the overlay`);
        assert.equal((block.match(/overscroll-behavior\s*:/g) || []).length, 1,
            `${selector} declares containment once`);
    }
});

test('the containment is appearance-neutral', () => {
    const frame = blockFor(css, '.modal-content');
    assert.match(frame, /max-height:\s*90vh\s*;/);
    assert.match(frame, /padding:\s*var\(--space-lg\)\s*;/);
    assert.match(frame, /contain:\s*layout paint\s*;/);

    const body = blockFor(css, `${FRAME} > .modal-body`);
    assert.match(body, /flex:\s*1 1 auto\s*;/);
    assert.match(body, /min-height:\s*0\s*;/);

    const dialogBody = blockFor(css, '.pcx-dialog-body');
    assert.match(dialogBody, /padding:\s*var\(--space-md\) var\(--space-lg\)\s*;/);
    assert.match(dialogBody, /color:\s*var\(--text-secondary\)\s*;/);
    assert.match(dialogBody, /contain:\s*layout paint\s*;/);
});

test('no hard-coded colours are introduced', () => {
    for (const [source, selector] of REGIONS) {
        assert.doesNotMatch(blockFor(source, selector), /#[0-9a-fA-F]{3,8}\b|\bhsl a?\(|\brgb\(/,
            `no hard-coded colours in: ${selector}`);
    }
});
