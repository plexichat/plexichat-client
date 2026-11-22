/**
 * Narrow-viewport guard for stacked toast notifications.
 *
 * `.toast-container` is pinned `bottom/right: 20px` and lays toasts out in a
 * flex column, so spacing between stacked toasts is already provided by
 * `gap: var(--space-sm)`. The defect this guards against is horizontal
 * viewport overflow: `.toast` used to have a fixed `max-width: 350px` with no
 * viewport-relative cap, so on a ~320px screen a 350px toast anchored 20px
 * from the right edge spilled ~50px off-screen to the left.
 *
 * The fix bounds the toast to the viewport minus both 20px (--space-5)
 * gutters while preserving the 350px desktop cap:
 *   max-width: min(350px, calc(100vw - 2 * var(--space-5)));
 *
 * Read the stylesheet directly — string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOAST_CSS = fileURLToPath(new URL('../../src/css/components/toast.css', import.meta.url));
const css = fs.readFileSync(TOAST_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('stacked toasts still have a gap so they do not overlap', () => {
    const block = blockFor('.toast-container');
    assert.match(block, /flex-direction:\s*column\b/);
    assert.match(block, /gap:\s*var\(--space-sm\)/);
});

test('.toast caps its width to the viewport minus both gutters', () => {
    const block = blockFor('.toast');
    assert.match(
        block,
        /max-width:\s*min\(350px,\s*calc\(100vw\s*-\s*2\s*\*\s*var\(--space-5\)\)\)/,
        'expected viewport-relative max-width on .toast',
    );
});

test('no fixed 350px-only toast max-width remains', () => {
    const block = blockFor('.toast');
    assert.doesNotMatch(block, /max-width:\s*350px\s*;/);
});
