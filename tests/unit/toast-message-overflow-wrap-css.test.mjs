/**
 * Long unbroken toast messages must wrap inside the toast box.
 *
 * `.toast` is capped to the viewport (`max-width: min(350px, 100vw - ...)`),
 * but nothing gave its text a break opportunity: a URL, an id or a long error
 * code painted past the rounded border, over the close control and, near the
 * right edge, off-screen. The surfaces' own comments call out that error
 * messages carry tokens, ids and URLs, so this is the common case, not an
 * edge case.
 *
 * The fix is one rule on the shared message class:
 *   .toast .pcx-toast-message { overflow-wrap: anywhere; }
 * `anywhere` (rather than `break-word`) also reduces the min-content width of
 * the flex-column `.pcx-toast` message, so the flex item can shrink and wrap
 * instead of overflowing. The rule deliberately stays off the base `.toast`
 * block, whose declarations are pinned by toast-base-rule-single-css.
 *
 * Reads stylesheet/JS text only - scalar/string assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/toast.css', import.meta.url),
    'utf8',
);

/** Exact, brace-balanced declaration body for a selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

const SURFACES = [
    'src/js/ui/toast.js',
    'src/js/ui/toast-center.js',
    'src/js/ui/toast-manager.js',
    'src/js/settings/utils.js',
    'src/js/ui/markdown.js',
];

test('the toast box is viewport-capped, so long text must wrap to fit', () => {
    assert.match(blockFor('.toast'),
        /max-width:\s*min\(350px,\s*calc\(100vw\s*-\s*2\s*\*\s*var\(--space-5\)\)\)/);
});

test('the shared toast message wraps anywhere instead of overflowing', () => {
    const block = blockFor('.toast .pcx-toast-message');
    assert.match(block, /overflow-wrap:\s*anywhere\s*;/);
});

test('the wrap stays off the base .toast rule', () => {
    // toast-base-rule-single-css pins .toast's exact declaration list; putting
    // overflow-wrap there would also restyle every toast child, not just text.
    assert.doesNotMatch(blockFor('.toast'), /overflow-wrap/);
});

test('every toast surface renders its message through .pcx-toast-message', () => {
    for (const rel of SURFACES) {
        const js = readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
        assert.match(js, /className\s*=\s*'pcx-toast-message'/,
            `${rel} must use the shared message class`);
    }
});
