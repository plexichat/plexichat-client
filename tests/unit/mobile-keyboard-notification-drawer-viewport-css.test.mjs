/**
 * Portrait-phone keyboard guard for the notification drawer.
 *
 * On mobile `.notification-dropdown` (layout/header.css, re-anchored by the
 * `body.mobile-layout` override in utilities/responsive.css) is a fixed drawer
 * pinned just below the header. Its height cap was anchor-relative against
 * `100dvh` - the layout viewport. The on-screen keyboard shrinks only the
 * visual viewport: mobile.js measures that overlap, publishes it as
 * `--keyboard-height` on <html> and flags `body.keyboard-visible`, while the
 * layout viewport keeps its height. The composer lives in the same document,
 * so the keyboard can already be open when the bell is tapped, and the
 * drawer's lower rows plus the end of its list scrollport sat behind the
 * keyboard.
 *
 * The fix subtracts the measured overlap from the same anchor-relative cap
 * while `body.mobile-layout.keyboard-visible`; `.notification-list` keeps its
 * own scrollport so every row stays reachable, and the resting geometry is
 * untouched with the keyboard closed.
 *
 * Scalar CSS-text and string assertions only - no DOM or layout engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const RESPONSIVE = read('../../src/css/utilities/responsive.css');
const HEADER = read('../../src/css/layout/header.css');
const VARIABLES = read('../../src/css/base/variables.css');
const MOBILE = read('../../src/js/mobile.js');
const APP_HTML = read('../../src/app.html');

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

const mobileDrawer = blockFor(RESPONSIVE, 'body.mobile-layout .notification-dropdown');
const drawerCaps = rulesFor(withoutComments(RESPONSIVE), '.notification-dropdown')
    .filter((rule) => /max-height\s*:/.test(rule.body));

test('the drawer is a fixed mobile surface with its own scrollport', () => {
    assert.match(mobileDrawer, /position:\s*fixed\s*;/);
    assert.match(
        mobileDrawer,
        /top:\s*calc\(var\(--header-height\)\s*\+\s*var\(--safe-area-top\)\s*\+\s*8px\)\s*;/,
        'anchored just below the header',
    );

    // The list is the scrollport inside the capped flex column, so a shorter
    // drawer loses no rows - they stay reachable by scrolling.
    const list = blockFor(HEADER, '.notification-list');
    assert.match(list, /flex:\s*1\s+1\s+auto\s*;/);
    assert.match(list, /min-height:\s*0\s*;/);
    assert.match(list, /overflow-y:\s*auto\s*;/);
});

test('the keyboard can be open over the drawer', () => {
    // Non-vacuity: the composer raises the keyboard in the same document,
    // and the bell that opens the drawer is right beside it.
    assert.match(APP_HTML, /id="message-input"/);
    assert.match(APP_HTML, /id="notifications-btn"/);
    assert.match(APP_HTML, /id="notification-dropdown"/);
    assert.match(VARIABLES, /--header-height:\s*64px\s*;/);
});

test('the resting mobile cap does not account for the keyboard', () => {
    // The pre-existing geometry: capped to the layout viewport only. The
    // keyboard-scoped rule below is the sole place the overlap is applied.
    assert.match(
        mobileDrawer,
        /max-height:\s*min\(480px,\s*calc\(100dvh\s*-\s*var\(--header-height\)\s*-\s*var\(--safe-area-top\)\s*-\s*16px\)\)\s*;/,
    );
    assert.doesNotMatch(mobileDrawer, /keyboard-height/);
});

test('keyboard-open drawer caps above the keyboard', () => {
    const matches = rulesFor(
        withoutComments(RESPONSIVE),
        'body.mobile-layout.keyboard-visible',
        '.notification-dropdown',
    ).filter((rule) => /max-height\s*:/.test(rule.body));
    assert.equal(matches.length, 1, 'expected one keyboard-scoped drawer cap');
    const body = matches[0].body;

    assert.match(body, /max-height:\s*min\(480px,/);
    assert.match(body, /max-height:\s*min\(480px,\s*calc\(100vh\s*-/);
    assert.match(body, /max-height:\s*min\(480px,\s*calc\(100dvh\s*-/);
    assert.ok(
        body.includes('100vh - var(--keyboard-height, 0px)'),
        'vh fallback tied to the measured keyboard height',
    );
    assert.ok(
        body.includes('100dvh - var(--keyboard-height, 0px)'),
        'dvh tracks mobile browser chrome',
    );
    assert.ok(body.includes('var(--header-height)'), 'keeps the below-header anchor');
    assert.ok(body.includes('var(--safe-area-top)'), 'keeps the top safe area');
    assert.ok(body.includes('16px'), 'keeps the anchor offset plus the bottom gutter');
    assert.ok(
        body.indexOf('100vh') < body.indexOf('100dvh'),
        'the vh fallback must be declared before the dvh cap',
    );
});

test('the cap only applies while the keyboard is open', () => {
    assert.ok(drawerCaps.length >= 2, 'responsive.css must cap the drawer at rest and with the keyboard');
    for (const rule of drawerCaps) {
        assert.match(
            rule.selector,
            /body\.mobile-layout/,
            `every drawer cap must be mobile-scoped, got: ${rule.selector}`,
        );
    }
    const scoped = drawerCaps.filter((rule) => /keyboard-height/.test(rule.body));
    assert.equal(scoped.length, 1);
    assert.match(scoped[0].selector, /body\.mobile-layout\.keyboard-visible/);
});

test('mobile.js publishes the keyboard height and clears it on close', () => {
    const apply = between(
        MOBILE,
        '_applyKeyboardAdjustments(keyboardHeight) {',
        '_resetKeyboardAdjustments()',
    );
    const setHeight = apply.indexOf(
        "document.documentElement.style.setProperty('--keyboard-height', keyboardHeight + 'px');",
    );
    const addClass = apply.indexOf("document.body.classList.add('keyboard-visible');");
    assert.notEqual(setHeight, -1, 'the keyboard height must be published as a custom property');
    assert.notEqual(addClass, -1, 'the keyboard-open state class must be added');
    assert.ok(setHeight < addClass, 'the height must exist before the class that makes the cap match');

    const reset = between(
        MOBILE,
        '_resetKeyboardAdjustments() {',
        '// Scroll back to top',
    );
    assert.match(reset, /document\.documentElement\.style\.removeProperty\('--keyboard-height'\)/);
    assert.match(reset, /document\.body\.classList\.remove\('keyboard-visible'\)/);
});
