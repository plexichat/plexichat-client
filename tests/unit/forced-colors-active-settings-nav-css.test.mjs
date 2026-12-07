/**
 * Windows High Contrast / `forced-colors: active` active settings-nav link.
 *
 * `.settings-nav a.active` (settings.html, toggled by settings/navigation.js)
 * marks the current section only with an author background
 * (`--surface-selected`) plus a subtle font-weight bump; the rule has no
 * border, shadow or pseudo-shape. forced-colors collapses author backgrounds
 * to the system Canvas colour, so the active link becomes visually identical
 * to its siblings and the selection disappears. sidebar.css now redraws the
 * selection with the Highlight / HighlightText system colours inside a
 * forced-colors block, leaving the normal theme alone.
 *
 * Tests inspect the stylesheet/JS as text only (scalar/boolean assertions,
 * no DOM construction or deep diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const js = readFileSync(
    new URL('../../src/js/settings/navigation.js', import.meta.url),
    'utf8',
);
const html = readFileSync(
    new URL('../../src/settings.html', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

/** Bodies of every `@media (forced-colors: active)` block, brace-balanced. */
function forcedColorsBlocks(source) {
    const marker = '@media (forced-colors: active)';
    const blocks = [];
    let start = source.indexOf(marker);
    while (start !== -1) {
        const open = source.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    blocks.push(source.slice(open + 1, i));
                    break;
                }
            }
        }
        start = source.indexOf(marker, start + marker.length);
    }
    assert.ok(blocks.length > 0, 'expected a forced-colors media block in sidebar.css');
    return blocks;
}

test('normal-theme active settings nav link is background-only (non-vacuity)', () => {
    const active = ruleFor(css, '.settings-nav a.active');
    const base = ruleFor(css, '.settings-nav a');

    assert.equal(/background:\s*var\(--surface-selected\)\s*;/.test(active), true,
        'the selected state relies on an author background token');
    assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
        'there is no real border on the active rule to survive forced-colors');
    assert.equal(/box-shadow\s*:/.test(active), false,
        'there is no shadow on the active rule to survive forced-colors');
    assert.equal(/(^|[^-])outline\s*:/.test(active), false,
        'there is no outline on the active rule');
    assert.equal(/::(before|after)/.test(active), false,
        'there is no pseudo-element shape on the active rule');
    assert.equal(/(^|[^-])border\s*:/.test(base) || /border-(top|right|bottom|left|block|inline)\s*:/.test(base), false,
        'the base link has no border to carry a selection edge');
});

test('navigation semantics mark the active link with aria-current', () => {
    assert.match(js, /link\.setAttribute\('aria-current', 'page'\)/,
        'navigation.js marks the active tab with aria-current="page"');
    assert.match(js, /link\.removeAttribute\('aria-current'\)/,
        'the attribute is removed from inactive tabs');
    assert.match(html, /href="#account" class="active" data-section="account"/,
        'the initial markup ships one active section link');
});

test('forced-colors redraws the active settings nav link with system colours', () => {
    const block = forcedColorsBlocks(css)
        .find((body) => body.includes('.settings-nav a.active'));
    assert.ok(block, 'expected a forced-colors rule covering .settings-nav a.active');

    assert.equal(block.includes('.settings-nav a[aria-current="page"]'), true,
        'the semantic aria-current hook is covered too');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active link a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'label and icon must stay legible on the Highlight fill');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const activeIndex = css.indexOf('.settings-nav a.active {');
    assert.notEqual(activeIndex, -1, 'base active rule present');
    const mediaIndex = css.indexOf('@media (forced-colors: active)', activeIndex);
    assert.equal(mediaIndex > activeIndex, true,
        'the forced-colors block must come after the base active rule');
    assert.equal(
        /background:\s*var\(--surface-selected\)\s*;/.test(ruleFor(css, '.settings-nav a.active')),
        true,
        'the base active rule still uses its original theme token',
    );
    assert.equal(
        /color:\s*var\(--text-primary\)\s*;/.test(ruleFor(css, '.settings-nav a.active')),
        true,
        'the base active rule still uses its original ink token',
    );
});
