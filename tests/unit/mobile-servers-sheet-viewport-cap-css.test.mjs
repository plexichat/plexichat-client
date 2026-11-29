/**
 * WCAG 1.4.10 reflow / drawer reachability guard for the mobile servers sheet.
 *
 * `#mobile-servers-sheet .mobile-sheet-content` is a bottom-anchored drawer
 * (`position: absolute; left/right: 0; bottom: 0`) holding an unbounded
 * `.mobile-servers-grid` of tiles. It had no height cap and no scroll region:
 * with a long server list at the 320px CSS width produced by 400% zoom (or on
 * a small phone) the grid grew upward past the top of the viewport, pushing
 * the sheet header and its Close button off-screen with no touch-reachable
 * dismiss path.
 *
 * The fix bounds the drawer to the visual viewport, pins the header, and makes
 * the body the scroll region. The open/close transform animation and every
 * colour/type/padding declaration are untouched.
 *
 * Reads the stylesheet and mobile.js directly - scalar string/attribute
 * assertions only, no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const JS = fs.readFileSync(
    new URL('../../src/js/mobile.js', import.meta.url),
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

test('the drawer keeps its bottom-anchored geometry and slide animation', () => {
    const content = blockFor('.mobile-sheet-content');
    assert.match(content, /position:\s*absolute\s*;/, 'sheet stays absolute');
    assert.match(content, /left:\s*0\s*;/, 'left anchor unchanged');
    assert.match(content, /right:\s*0\s*;/, 'right anchor unchanged');
    assert.match(content, /bottom:\s*0\s*;/, 'bottom anchor unchanged');
    assert.match(content, /transform:\s*translateY\(100%\)\s*;/, 'closed start state unchanged');
    assert.match(content, /border-radius:\s*24px 24px 0 0\s*;/, 'sheet corners unchanged');
    assert.match(
        CSS,
        /\.mobile-sheet\.open \.mobile-sheet-content\s*\{[^}]*transform:\s*translateY\(0\)\s*;/,
        'open end state unchanged',
    );
});

test('the drawer is height-bounded so it cannot grow past the viewport', () => {
    const content = blockFor('.mobile-sheet-content');
    assert.match(content, /display:\s*flex\s*;/, 'content is a flex column');
    assert.match(content, /flex-direction:\s*column\s*;/, 'header and body stack');
    assert.match(
        content,
        /max-height:\s*min\(85dvh,\s*640px\)\s*;/,
        'drawer height is capped to the visual viewport',
    );
    assert.doesNotMatch(content, /max-height:\s*100dvh/, 'leave a tap strip above the drawer');
});

test('the Close header stays pinned above the scrolling body', () => {
    const header = blockFor('.mobile-sheet-header');
    assert.match(header, /flex-shrink:\s*0\s*;/, 'header never shrinks away');
    assert.match(header, /justify-content:\s*space-between\s*;/, 'header layout unchanged');
});

test('only the sheet body scrolls, and the scroll chain is contained', () => {
    const body = blockFor('.mobile-sheet-body');
    assert.match(body, /min-height:\s*0\s*;/, 'flex item may shrink below content height');
    assert.match(body, /overflow-y:\s*auto\s*;/, 'server grid becomes the scroll region');
    assert.match(body, /overscroll-behavior:\s*contain\s*;/, 'scroll does not chain to the page behind');
    assert.match(body, /display:\s*grid\s*;/, 'grid layout unchanged');

    const content = blockFor('.mobile-sheet-content');
    assert.doesNotMatch(
        content,
        /(?:^|[;\s])overflow(?:-y)?:\s*(?:auto|scroll)\b/,
        'the whole drawer must not scroll (would carry the header off-screen)',
    );
});

test('paint and spacing declarations are preserved, not replaced', () => {
    const content = blockFor('.mobile-sheet-content');
    assert.match(content, /background:\s*var\(--bg-secondary\)\s*;/, 'surface token unchanged');
    assert.match(content, /box-shadow:\s*0 -16px 40px rgb\(0, 0, 0, 0\.35\)\s*;/, 'shadow unchanged');
    assert.match(
        content,
        /padding:\s*var\(--space-md\) var\(--space-md\) calc\(var\(--space-md\) \+ var\(--safe-area-bottom\)\)\s*;/,
        'padding and safe-area inset unchanged',
    );

    const body = blockFor('.mobile-sheet-body');
    assert.match(body, /gap:\s*var\(--space-lg\)\s*;/, 'body gap token unchanged');
});

test('the sheet markup still mounts a focusable Close control', () => {
    assert.ok(JS.includes('class="mobile-sheet-content"'), 'sheet content wrapper mounted');
    assert.ok(JS.includes('class="mobile-sheet-header"'), 'pinned header mounted');
    assert.ok(JS.includes('class="mobile-sheet-close"'), 'Close control mounted');
    assert.ok(
        JS.includes("sheet.querySelector('.mobile-sheet-close')?.focus?.()"),
        'focus still lands on Close when the sheet opens',
    );
});
