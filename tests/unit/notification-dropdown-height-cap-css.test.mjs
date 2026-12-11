/**
 * The notification dropdown must stay on screen and scroll internally on
 * short viewports, mirroring the suite app-picker stable-height fix.
 *
 * `.notification-dropdown` is a flex column anchored below the bell
 * (`top: 100%` inside the 64px header) with a pinned header and a list
 * scrollport, but its height cap was a fixed `max-height: 400px` and the
 * list carried its own fixed `max-height: 320px` with no flex/min-height.
 * Its content floor is therefore header (~44px incl. the text line) +
 * 320px list + borders, so on a short viewport (split window, landscape,
 * zoom) the bottom of the list scrollport sat below the fold and the
 * notifications in it were unreachable - there was nowhere to scroll to
 * because the part that scrolls was itself off screen. The mobile-layout
 * breakpoint already re-capped to a viewport-relative value
 * (`min(60vh, 480px)`); the base (desktop) rule never did.
 *
 * Fix: cap the dropdown to the space below the header plus an 8px
 * bottom gutter, keeping 400px (480px on mobile-layout) as the
 * tall-viewport preference, and let `.notification-list` flex with
 * `min-height: 0` inside the capped column (its 320px preferred cap,
 * overflow and stable gutter unchanged), as in the suite picker fix.
 * The vh declaration precedes the dvh one as the fallback, matching
 * components/context-menu.css.
 *
 * Reads the stylesheets and the token file as text - scalar assertions
 * only, no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const headerCss = stripComments(read('src/css/layout/header.css'));
const responsiveCss = stripComments(read('src/css/utilities/responsive.css'));
const variables = stripComments(read('src/css/base/variables.css'));

/** Declaration block for an exact selector (first rule). */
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
    assert.fail(`unterminated CSS block: ${selector}`);
}

function pxIn(block, property) {
    const match = block.match(new RegExp(`${property}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing px value for ${property}`);
    return Number(match[1]);
}

function tokenPx(name) {
    const match = variables.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([0-9.]+)px`));
    assert.ok(match, `missing token ${name}`);
    return Number(match[1]);
}

const dropdown = blockFor(headerCss, '.notification-dropdown');
const list = blockFor(headerCss, '.notification-list');
const dropdownHead = blockFor(headerCss, '.notification-header');
const mobileDropdown = blockFor(responsiveCss, 'body.mobile-layout .notification-dropdown');

const headerHeight = tokenPx('--header-height');
const space3 = tokenPx('--space-3');
const listCap = pxIn(list, 'max-height');

test('non-vacuity: fixed caps alone overflow a short viewport', () => {
    assert.equal(headerHeight, 64, 'header token anchors the dropdown');
    assert.equal(space3, 12);
    assert.equal(listCap, 320, 'list preferred cap');
    // Lower bound on the content floor, text line excluded (which only
    // understates it): header vertical padding 2*12 + header border 1 +
    // list cap 320 + dropdown borders 2.
    const floor = 2 * space3 + 1 + listCap + 2;
    assert.equal(floor, 347);
    // Anchored at or below the header bottom in a 400px-tall viewport,
    // even the floor runs past the bottom edge before any text line.
    assert.ok(headerHeight + floor > 400,
        'content-driven dropdown overflowed a 400px-tall viewport (floor 347 + 64 anchor)');
});

test('the base dropdown is capped to the space below the header', () => {
    assert.match(dropdown, /display:\s*flex\s*;/);
    assert.match(dropdown, /flex-direction:\s*column\s*;/);
    assert.match(
        dropdown,
        /max-height:\s*min\(400px,\s*calc\(100vh\s*-\s*var\(--header-height\)\s*-\s*8px\)\)\s*;/,
        'vh fallback cap keeps the 400px preference',
    );
    assert.match(
        dropdown,
        /max-height:\s*min\(400px,\s*calc\(100dvh\s*-\s*var\(--header-height\)\s*-\s*8px\)\)\s*;/,
        'dvh cap leaves the header plus an 8px bottom gutter',
    );
    assert.doesNotMatch(dropdown, /max-height:\s*400px\s*;/,
        'the bare fixed cap is gone');
    // Anchor geometry and width are untouched.
    assert.match(dropdown, /top:\s*100%\s*;/);
    assert.match(dropdown, /width:\s*360px\s*;/);
    assert.match(dropdown, /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/);
});

test('the mobile-layout breakpoint re-caps for its fixed anchor', () => {
    assert.match(mobileDropdown, /position:\s*fixed\s*;/);
    assert.match(
        mobileDropdown,
        /top:\s*calc\(var\(--header-height\)\s*\+\s*var\(--safe-area-top\)\s*\+\s*8px\)\s*;/,
    );
    assert.match(
        mobileDropdown,
        /max-height:\s*min\(480px,\s*calc\(100dvh\s*-\s*var\(--header-height\)\s*-\s*var\(--safe-area-top\)\s*-\s*16px\)\)\s*;/,
        '400/480px preference kept, capped to the space below the anchor plus gutter',
    );
    assert.doesNotMatch(mobileDropdown, /60vh/,
        'the vh-only percentage cap is replaced by the anchor-relative cap');
});

test('header stays pinned while the list flexes and keeps scrolling', () => {
    assert.match(dropdownHead, /flex-shrink:\s*0\s*;/, 'title strip must not shrink');
    assert.match(list, /flex:\s*1\s+1\s+auto\s*;/, 'list takes the remaining column space');
    assert.match(list, /min-height:\s*0\s*;/, 'list must shrink below its 320px preference');
    // Existing scrollport contract is preserved, not replaced.
    assert.match(list, /max-height:\s*320px\s*;/, 'tall-viewport preference unchanged');
    assert.match(list, /overflow-y:\s*auto\s*;/);
    assert.match(list, /scrollbar-gutter:\s*stable\s*;/);
});

test('scalar geometry: capped dropdowns end inside short viewports', () => {
    // Pinned chrome lower bound from authored px only (text line
    // excluded): header padding 2*12 + header border 1 + dropdown
    // borders 2.
    const pinnedChrome = 2 * space3 + 1 + 2;
    assert.equal(pinnedChrome, 27);

    // Base rule at a 400px-tall viewport: cap = min(400, 400-64-8)=328.
    const cap400 = Math.min(400, 400 - headerHeight - 8);
    assert.equal(cap400, 328);
    assert.ok(headerHeight + cap400 <= 400 - 8,
        'dropdown bottom lands at least 8px above the viewport bottom');
    assert.equal(cap400 - pinnedChrome, 301,
        'list scrollport remains large at 400px tall');

    // 360px-tall landscape: cap 288, still a usable scrollport.
    const cap360 = Math.min(400, 360 - headerHeight - 8);
    assert.equal(cap360, 288);
    assert.ok(cap360 - pinnedChrome > 0, 'list never collapses to zero height');

    // Tall viewport: the authored 400px preference is unchanged.
    assert.equal(Math.min(400, 900 - headerHeight - 8), 400);

    // Mobile-layout at 360px tall, safe-area inset 0: anchor 72px,
    // cap min(480, 360-64-0-16)=280, bottom = 352 = viewport - 8.
    const mobileAnchor = headerHeight + 0 + 8;
    const mobileCap = Math.min(480, 360 - headerHeight - 0 - 16);
    assert.equal(mobileCap, 280);
    assert.equal(mobileAnchor + mobileCap, 360 - 8);
});

test('the fix is geometry-only: no colour or type declarations added', () => {
    for (const [name, block] of [['dropdown', dropdown], ['list', list], ['mobile', mobileDropdown]]) {
        assert.doesNotMatch(block, /\bcolor\s*:/, `${name} gains no ink declaration`);
        assert.doesNotMatch(block, /\bfont-size\s*:/, `${name} gains no type declaration`);
    }
});
