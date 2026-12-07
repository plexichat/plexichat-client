/**
 * WCAG 1.4.10 reflow guard for the chat content header.
 *
 * `.content-header` used to be a single-line flex row with a fixed
 * `height: var(--header-height)` and no wrapping. At the 320px CSS width
 * produced by 400% zoom (or a 320px phone) its content box is 288px after
 * the 16px side padding. The mobile menu button (40px) and two 12px gaps
 * leave 224px for the channel title and the action buttons, and five 40px
 * action buttons (search, pinned, artifacts, members, notifications) plus
 * four 4px gaps need 216px. `#content-title` was the only shrinkable
 * segment, so it collapsed to an 8px ellipsis sliver, and an admin's sixth
 * button (server settings) pushed the action row 36px past the viewport.
 *
 * The fix makes the header a wrapping flex row with a `min-height` instead
 * of a fixed height, floors the title's flex basis at 128px so the actions
 * move to their own row instead of squeezing the channel name, and lets the
 * action row itself wrap when even a full row is too narrow. Geometry only:
 * colours, type, padding and the button set are untouched.
 *
 * Reads stylesheets directly - scalar string/attribute assertions only, no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
    new URL('../../src/css/layout/header.css', import.meta.url),
    'utf8',
);
const RESPONSIVE = fs.readFileSync(
    new URL('../../src/css/utilities/responsive.css', import.meta.url),
    'utf8',
);
const TOKENS = fs.readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector, including grouped selector lists. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const selectors = match[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
        if (selectors.includes(selector)) return match[2];
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('content header keeps its flex-row chrome', () => {
    const header = blockFor(CSS, '.content-header');
    assert.match(header, /display:\s*flex\b/, 'header stays a flex row');
    assert.match(header, /align-items:\s*center\b/, 'segments stay vertically centered');
    assert.match(header, /gap:\s*var\(--space-3\)\s*;/, 'column gap stays token-backed');
    assert.match(header, /padding:\s*0 var\(--message-padding-left\)\s*;/, 'side padding unchanged');
    assert.match(header, /border-bottom:\s*1px solid var\(--border\)\s*;/, 'bottom border unchanged');
    assert.match(header, /background:\s*transparent\s*;/, 'header fill unchanged');
});

test('content header can grow past one row instead of clipping', () => {
    const header = blockFor(CSS, '.content-header');
    assert.match(header, /flex-wrap:\s*wrap\b/, 'header segments must wrap at narrow widths');
    assert.doesNotMatch(header, /flex-wrap:\s*nowrap\b/);
    assert.match(header, /min-height:\s*var\(--header-height\)\s*;/, 'normal single-row height is kept as a floor');
    assert.doesNotMatch(
        header,
        /(?:^|[;\s])height:\s*var\(--header-height\)\s*;/,
        'a fixed height would clip the wrapped second row',
    );
    assert.match(header, /row-gap:\s*var\(--space-2\)\s*;/, 'wrapped rows use a token-backed gap');
});

test('the channel title keeps a readable floor before actions wrap', () => {
    const title = blockFor(CSS, '.content-header-title');
    assert.match(title, /flex:\s*1 1 128px\s*;/, 'title basis is floored at 128px');
    assert.match(title, /min-width:\s*0\b/, 'title may still shrink below its content width');
});

test('the action row stacks under the title and wraps internally when needed', () => {
    const actions = blockFor(CSS, '.content-header-actions');
    assert.match(actions, /display:\s*flex\b/);
    assert.match(actions, /margin-left:\s*auto\b/, 'actions stay right-aligned on their row');
    assert.match(actions, /flex-wrap:\s*wrap\b/, 'buttons may wrap inside an over-narrow action row');
    assert.match(actions, /justify-content:\s*flex-end\b/, 'wrapped buttons stay right-aligned');
    assert.match(actions, /gap:\s*var\(--space-1\)\s*;/, 'button gap stays token-backed');
});

test('the arithmetic inputs that made the title collapse are unchanged', () => {
    // 320px - 2*16px padding = 288px content, 44px menu + 2*12px gaps = 220px
    // for title + actions, 5*44px buttons + 4*4px gaps = 236px. The actions no
    // longer fit beside the 128px title floor, so the header's flex-wrap moves
    // them to their own row (they fit there: 236px < 288px); the point of this
    // test is that the fixed arithmetic inputs stay pinned.
    const mobileBtn = blockFor(
        RESPONSIVE,
        'body.mobile-layout .content-header-actions .header-action-btn',
    );
    assert.match(
        mobileBtn,
        /min-width:\s*44px\s*;/,
        'mobile action buttons keep the documented 44px touch floor',
    );
    assert.match(TOKENS, /--space-1:\s*4px\s*;/, '--space-1 must remain 4px');
    assert.match(TOKENS, /--space-2:\s*8px\s*;/, '--space-2 must remain 8px');
    assert.match(TOKENS, /--space-3:\s*12px\s*;/, '--space-3 must remain 12px');
    assert.match(TOKENS, /--header-height:\s*64px\s*;/, '--header-height must remain 64px');
});
