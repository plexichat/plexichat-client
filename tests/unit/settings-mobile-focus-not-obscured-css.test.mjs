/**
 * Focus not obscured by the sticky settings header (WCAG 2.4.11 / 2.4.12).
 *
 * settings.html puts `.settings-mobile-header` as the first child of
 * `.settings-main`, and on mobile that header is `position: sticky; top: 0`
 * inside the `.settings-main` scrollport (utilities/responsive.css). Every
 * form field, nav link and button of the active section scrolls beneath it.
 * When Tab moves focus to a control that is above the visible area, the
 * browser scrolls it into view flush against the scrollport's top edge - the
 * header's sticky band then paints over it, so the focused control is fully
 * hidden (the exact case 2.4.11 forbids).
 *
 * The fix reserves the header's sticky band with `scroll-padding-top` on the
 * scrollport, so focus-driven scrolling stops below the header. The band is
 * the header's own box: the 24px menu control (plus 2 * --space-md padding
 * and the 1px bottom border).
 *
 * Scalar CSS-text assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const VARIABLES = read('../../src/css/base/variables.css');
const SETTINGS_HTML = read('../../src/settings.html');

const withoutComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    assert.fail('unbalanced CSS block');
}

/** Every style rule with its full at-rule context (outermost first). */
function allRules(css) {
    const plain = withoutComments(css);
    const rules = [];
    const stack = [];
    let prelude = '';
    let i = 0;
    while (i < plain.length) {
        const ch = plain[i];
        if (ch === ';') { prelude = ''; i += 1; continue; }
        if (ch === '}') { stack.pop(); prelude = ''; i += 1; continue; }
        if (ch !== '{') { prelude += ch; i += 1; continue; }
        const selector = prelude.trim().replace(/\s+/g, ' ');
        prelude = '';
        if (selector.startsWith('@')) { stack.push(selector); i += 1; continue; }
        const close = blockEnd(plain, i);
        rules.push({ selector, body: plain.slice(i + 1, close), atRules: [...stack] });
        i = close + 1;
    }
    return rules;
}

/** Rules whose selector mentions every needle, in any at-rule context. */
function rulesFor(css, ...needles) {
    return allRules(css).filter((rule) => needles.every((needle) => rule.selector.includes(needle)));
}

test('the sticky mobile header lives inside the settings-main scrollport', () => {
    assert.match(
        SETTINGS_HTML,
        /<main class="settings-main" id="settings-main"[^>]*>\s*<div class="settings-mobile-header">/,
        'the header must be a child of the scrollport it can obscure',
    );
});

test('the mobile settings header is a sticky band over the scrollport', () => {
    const [header] = rulesFor(RESPONSIVE, 'body.settings-page.mobile-layout', '.settings-mobile-header')
        .filter((rule) => /position\s*:\s*sticky\s*;/.test(rule.body));
    assert.ok(header, 'missing the sticky mobile settings header rule');
    assert.match(header.body, /top:\s*0\s*;/, 'the header pins to the scrollport top edge');
    assert.match(header.body, /padding:\s*var\(--space-md\)\s*;/, 'the band height includes its padding');
    assert.match(header.body, /border-bottom:\s*1px solid var\(--border\)\s*;/, 'the band height includes its border');
});

test('the settings scrollport reserves the sticky header band', () => {
    const [main] = rulesFor(RESPONSIVE, 'body.settings-page.mobile-layout', '.settings-main')
        .filter((rule) => /overflow-y\s*:\s*auto\s*;/.test(rule.body));
    assert.ok(main, 'missing the mobile settings-main scrollport rule');
    assert.match(
        main.body,
        /scroll-padding-top:\s*calc\(var\(--space-6\) \+ 2 \* var\(--space-md\) \+ 1px\)\s*;/,
        'focus-driven scrolling must stop below the header band',
    );
});

test('the reserved band matches the header box it offsets', () => {
    const [control] = rulesFor(RESPONSIVE, '.settings-mobile-header', '.icon-btn')
        .filter((rule) => /height\s*:/.test(rule.body));
    assert.ok(control, 'missing the mobile header control box');
    assert.match(control.body, /height:\s*24px\s*;/, 'the menu control is 24px tall');
    assert.match(VARIABLES, /--space-6:\s*24px\s*;/, 'the band calc uses --space-6 for that 24px control');
});
