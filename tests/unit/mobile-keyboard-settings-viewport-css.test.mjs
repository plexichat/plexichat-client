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
    const plain = withoutComments(css);
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    return plain.slice(open + 1, blockEnd(plain, open));
}

/** Selector and declaration body of every top-level rule (at-rules included as one rule). */
function allRules(css) {
    const plain = withoutComments(css);
    const rules = [];
    let i = 0;
    while (i < plain.length) {
        const open = plain.indexOf('{', i);
        if (open === -1) break;
        const close = blockEnd(plain, open);
        rules.push({
            selector: plain.slice(i, open).trim().replace(/\s+/g, ' '),
            body: plain.slice(open + 1, close),
        });
        i = close + 1;
    }
    return rules;
}

/** Top-level rules whose selector mentions every needle. */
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

test('every keyboard-height consumer in the settings rules is keyboard-scoped', () => {
    for (const rule of allRules(RESPONSIVE)) {
        if (!rule.body.includes('var(--keyboard-height')) continue;
        if (!rule.selector.includes('settings')) continue;
        assert.match(
            rule.selector,
            /body\.settings-page\.mobile-layout\.keyboard-visible/,
            `settings rule may only read --keyboard-height under the keyboard-open scope, got: ${rule.selector}`,
        );
    }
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
