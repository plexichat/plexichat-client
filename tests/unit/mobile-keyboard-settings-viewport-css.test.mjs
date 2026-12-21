/**
 * Portrait-phone keyboard guard for the settings shell.
 *
 * settings.html is its own document: `body.settings-page` lays out a
 * `.settings-container` at `height: 100dvh` (layout/grid.css, restated in the
 * mobile column in utilities/responsive.css) with `.settings-main` as the
 * panel scrollport and, on mobile, `.settings-sidebar` as a fixed drawer
 * pinned `top: 0; bottom: 0`. The on-screen keyboard only shrinks the visual
 * viewport: mobile.js measures that overlap, publishes --keyboard-height and
 * flags body.keyboard-visible (entry-settings imports ./mobile), while the
 * layout viewport keeps its full height. The shell therefore kept its full
 * height with the keyboard open: the drawer's lower rows (the PlexiSuite
 * links, Log Out) sat behind the keyboard, and a focused field in
 * .settings-main could only be scrolled to a scrollport that itself extended
 * under it.
 *
 * The fix caps the shell to the visible height and lifts the fixed drawer's
 * bottom edge by the measured overlap while the keyboard is open. Both keep
 * their own scrollports, so every nav row and field stays reachable, and the
 * resting geometry is untouched with the keyboard closed.
 *
 * Scalar CSS-text and string assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const GRID = read('../../src/css/layout/grid.css');
const MAIN_CONTENT = read('../../src/css/layout/main-content.css');
const SETTINGS_HTML = read('../../src/settings.html');
const ENTRY_SETTINGS = read('../../src/js/entry-settings.js');
const MOBILE = read('../../src/js/mobile.js');
const NAVIGATION = read('../../src/js/settings/navigation.js');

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

/** Declaration body of the first exact `selector { ... }` rule. */
function blockFor(css, selector) {
    const matches = allRules(css).filter((rule) => rule.selector === selector);
    assert.ok(matches.length > 0, `missing CSS rule: ${selector}`);
    return matches[0].body;
}

/**
 * Every style rule with its full at-rule context (outermost first).
 *
 * The previous walker stopped at an at-rule and returned the whole block as
 * one pseudo-rule, so a declaration nested in @media was invisible to the
 * selector filters below. Keeping the stack attributes each rule to every
 * enclosing at-rule instead.
 */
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

/** Slice of `src` between two markers (the end marker is excluded). */
function between(src, startMarker, endMarker) {
    const a = src.indexOf(startMarker);
    assert.notEqual(a, -1, `missing start marker: ${startMarker}`);
    const b = src.indexOf(endMarker, a + startMarker.length);
    assert.notEqual(b, -1, `missing end marker: ${endMarker}`);
    return src.slice(a, b);
}

test('the settings page ships the shell and loads the keyboard detector', () => {
    assert.match(SETTINGS_HTML, /<body class="settings-page">/);
    assert.match(SETTINGS_HTML, /<div class="settings-container">/);
    assert.match(SETTINGS_HTML, /<aside class="settings-sidebar" id="settings-sidebar"/);
    assert.match(SETTINGS_HTML, /<main class="settings-main" id="settings-main"/);
    // Non-vacuity: --keyboard-height / body.keyboard-visible are only
    // published on this page because the settings entry imports mobile.js.
    assert.match(ENTRY_SETTINGS, /import '\.\/mobile';/);
});

test('the settings shell is pinned to the layout viewport at rest', () => {
    assert.match(blockFor(GRID, '.settings-container'), /height:\s*100dvh\s*;/);

    const mobileShell = blockFor(RESPONSIVE, 'body.settings-page.mobile-layout .settings-container');
    assert.match(mobileShell, /flex-direction:\s*column\s*;/);
    assert.match(mobileShell, /height:\s*100dvh\s*;/);

    const drawer = blockFor(RESPONSIVE, 'body.settings-page.mobile-layout .settings-sidebar');
    assert.match(drawer, /position:\s*fixed\s*;/);
    assert.match(drawer, /top:\s*0\s*;/);
    assert.match(drawer, /bottom:\s*0\s*;/);
    assert.match(drawer, /overflow-y:\s*auto\s*;/);

    assert.match(blockFor(MAIN_CONTENT, '.settings-main'), /overflow-y:\s*auto\s*;/);
});

test('the keyboard-open shell is capped to the space above the keyboard', () => {
    const matches = rulesFor(RESPONSIVE, 'body.settings-page.mobile-layout.keyboard-visible', '.settings-container')
        .filter((rule) => /height\s*:/.test(rule.body));
    assert.equal(matches.length, 1, 'expected one keyboard-scoped height cap for the shell');
    const body = matches[0].body;
    assert.match(body, /height:\s*calc\(100vh - var\(--keyboard-height, 0px\)\)\s*;/);
    assert.match(body, /height:\s*calc\(100dvh - var\(--keyboard-height, 0px\)\)\s*;/);
    assert.ok(
        body.indexOf('100vh') < body.indexOf('100dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('the keyboard-open drawer is lifted above the keyboard', () => {
    const matches = rulesFor(RESPONSIVE, 'body.settings-page.mobile-layout.keyboard-visible', '.settings-sidebar')
        .filter((rule) => /bottom\s*:/.test(rule.body));
    assert.equal(matches.length, 1, 'expected one keyboard-scoped bottom lift for the drawer');
    // `bottom` accepts a unitless zero fallback; the measured value is px.
    assert.match(matches[0].body, /bottom:\s*var\(--keyboard-height,\s*0(?:px)?\)\s*;/);
    assert.match(matches[0].selector, /\.settings-sidebar\.open/,
        'the lift belongs to the open drawer, not the off-canvas resting state');
});

/** Settings rules that read --keyboard-height outside the keyboard-open scope. */
function unscopedKeyboardConsumers(css) {
    return allRules(css).filter((rule) =>
        rule.body.includes('var(--keyboard-height')
        && rule.selector.includes('settings')
        && !/body\.settings-page\.mobile-layout\.keyboard-visible/.test(rule.selector));
}

test('every keyboard-height consumer in the settings rules is keyboard-scoped', () => {
    assert.deepEqual(
        unscopedKeyboardConsumers(RESPONSIVE).map((rule) => rule.selector),
        [],
        'settings rules may only read --keyboard-height under the keyboard-open scope',
    );
});

test('the keyboard-consumer scan sees rules nested inside at-rules (self-test)', () => {
    const synthetic = [
        '@media (width <= 768px) {',
        '    body.settings-page.mobile-layout .settings-main {',
        '        max-height: calc(100dvh - var(--keyboard-height, 0px));',
        '    }',
        '}',
        '@media (width <= 768px) {',
        '    body.settings-page.mobile-layout.keyboard-visible .settings-main {',
        '        max-height: calc(100dvh - var(--keyboard-height, 0px));',
        '    }',
        '}',
    ].join('\n');
    const offenders = unscopedKeyboardConsumers(synthetic);
    assert.equal(offenders.length, 1,
        'a media-nested unscoped consumer is scanned, not skipped as opaque at-rule text');
    assert.match(offenders[0].selector, /\.settings-main/);
    assert.deepEqual(offenders[0].atRules, ['@media (width <= 768px)'],
        'the offender keeps the full at-rule context that hid it before');
});

test('the resting settings geometry is untouched', () => {
    const mobileShell = blockFor(RESPONSIVE, 'body.settings-page.mobile-layout .settings-container');
    assert.doesNotMatch(mobileShell, /keyboard-height/);
    const drawer = blockFor(RESPONSIVE, 'body.settings-page.mobile-layout .settings-sidebar');
    assert.doesNotMatch(drawer, /keyboard-height/);
    assert.match(drawer, /bottom:\s*0\s*;/);
});

test('the active-row reveal still targets the drawer scrollport the cap bounds', () => {
    // The nav column is the scroll container (overflow-y auto above), so the
    // activation reveal only needs `block: 'nearest'` to keep an off-fold
    // active row visible - once the drawer's box ends above the keyboard,
    // that same scrollIntoView can no longer leave the row under it.
    const activate = between(NAVIGATION, 'const activeLink = navLinks.find', 'if (sectionChanged');
    assert.match(activate, /scrollIntoView\(\{ block: 'nearest', inline: 'nearest' \}\)/);
});

test('mobile.js publishes the keyboard height before the class that gates the caps', () => {
    const apply = between(
        MOBILE,
        '_applyKeyboardAdjustments(keyboardHeight) {',
        '_resetKeyboardAdjustments()',
    );
    const setHeight = apply.indexOf(
        "document.documentElement.style.setProperty('--keyboard-height', keyboardHeight + 'px');",
    );
    const addClass = apply.indexOf("document.body.classList.add('keyboard-visible');");
    assert.notEqual(setHeight, -1);
    assert.notEqual(addClass, -1);
    assert.ok(setHeight < addClass);

    const reset = between(MOBILE, '_resetKeyboardAdjustments() {', '// Scroll back to top');
    assert.match(reset, /style\.removeProperty\('--keyboard-height'\)/);
    assert.match(reset, /classList\.remove\('keyboard-visible'\)/);
});
