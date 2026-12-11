/**
 * The IntelliSense overlays mounted by intellisense-ux.js (completions,
 * signature help, hover docs) must stay on screen and scroll internally
 * on short viewports.
 *
 * Their placement helper, positionNearCaret(), already clamps with
 * resolveNearCaretPosition() using the panel's measured offsetHeight -
 * but clamping a top offset cannot fit a panel that is taller than the
 * viewport itself: resolveNearCaretPosition() floors the top at its
 * 8px margin (maxTop = max(margin, viewportH - panelH - margin)), so a
 * panel taller than viewportH - 16px still ran past the bottom fold.
 * None of the three overlay classes carried any max-height or scroll
 *port, and the completion panel is tall by construction: 20 suggestion
 * rows (suggestCompletions(..., 20)) plus a detail strip inside the
 * .plexiscript-overlay base's 24px of vertical padding and borders.
 * The rows carry no height rule of their own, so each row's line box
 * inherits the body floor (--font-size-base at --leading-normal).
 * On a 400px-tall viewport (split window, landscape phone, zoom) that
 * floor alone exceeds the space between the placement margins, so the
 * last rows sat below the fold with nowhere to scroll to.
 *
 * Fix: cap the three intellisense-ux overlay classes to the viewport
 * minus 16px gutters (vh fallback first, then dvh, matching
 * components/context-menu.css) with overflow-y: auto, so the height
 * positionNearCaret() measures is itself capped and the clamp can fit
 * the panel. The other .plexiscript-overlay panels (commit/diff/debug
 * at 70vh, stash picker at 60vh) keep their own caps and are untouched.
 *
 * Reads the stylesheet, the token file and the placement module as
 * text - scalar assertions only, no DOM construction and no deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)), 'utf8',
);
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const css = stripComments(read('src/css/features/plexiscript.css'));
const variables = stripComments(read('src/css/base/variables.css'));
const uxJs = read('src/js/plexiscript/intellisense-ux.js');

/** Declaration block following an anchor text (selector or group end). */
function blockAfter(source, anchor) {
    const at = source.indexOf(anchor);
    assert.ok(at !== -1, `missing anchor: ${anchor}`);
    const open = source.indexOf('{', at);
    assert.ok(open !== -1, `unterminated rule after: ${anchor}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unterminated CSS block after: ${anchor}`);
}

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    return blockAfter(source, selector);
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

function tokenNumber(name) {
    const match = variables.match(new RegExp(`${name.replace(/-/g, '\\-')}:\\s*([0-9.]+)`));
    assert.ok(match, `missing numeric token ${name}`);
    return Number(match[1]);
}

const overlay = blockFor(css, '.plexiscript-overlay');
const uxGroup = blockAfter(css, '.plexiscript-ux-hover');
const commitPanel = blockFor(css, '.plexiscript-commit-panel');

const padding = pxIn(overlay, 'padding');
const border = pxIn(overlay, 'border');
const fontBase = tokenPx('--font-size-base');
const leading = tokenNumber('--leading-normal');

const rowMatch = uxJs.match(/suggestCompletions\(state\.language,\s*prefix,\s*(\d+)\)/);
assert.ok(rowMatch, 'completion row count not found in intellisense-ux.js');
const rowCount = Number(rowMatch[1]);

const marginMatch = uxJs.match(/margin\s*=\s*(\d+)/);
assert.ok(marginMatch, 'placement margin not found in intellisense-ux.js');
const margin = Number(marginMatch[1]);

test('non-vacuity: the uncapped completion panel overflows a short viewport', () => {
    assert.equal(rowCount, 20, 'completion list row count');
    assert.equal(margin, 8, 'placement margin floors the top at 8px');
    assert.equal(padding, 12, 'overlay base padding token');
    assert.equal(border, 1, 'overlay base border');
    assert.equal(fontBase, 14, 'body font-size token');
    assert.equal(leading, 1.5, 'body line-height token');
    // Lower bound on the panel height, detail strip excluded (which
    // only understates it): 20 unstyled rows at the inherited line box
    // (14px * 1.5 = 21px each) + vertical padding + borders.
    const rowFloor = fontBase * leading;
    assert.equal(rowFloor, 21);
    const floor = rowCount * rowFloor + 2 * padding + 2 * border;
    assert.equal(floor, 446);
    // Between the 8px placement margins a 400px-tall viewport offers
    // 384px; the floored panel does not fit, and with no max-height or
    // overflow there was no scrollport to reach the last rows.
    assert.ok(floor > 400 - 2 * margin,
        'uncapped panel floor 446px exceeds the 384px a 400px viewport offers');
    assert.doesNotMatch(overlay, /max-height\s*:/,
        'the overlay base carried no height cap before this fix');
});

test('the three intellisense-ux overlays are capped to the viewport', () => {
    assert.match(
        uxGroup,
        /max-height:\s*calc\(100vh\s*-\s*16px\)\s*;/,
        'vh fallback cap leaves 8px gutters top and bottom',
    );
    assert.match(
        uxGroup,
        /max-height:\s*calc\(100dvh\s*-\s*16px\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(
        uxGroup.indexOf('100vh') < uxGroup.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback',
    );
    assert.doesNotMatch(uxGroup, /max-height:\s*[0-9.]+px\s*;/,
        'no bare fixed cap replaces the viewport-relative one');
    assert.match(uxGroup, /overflow-y:\s*auto\s*;/,
        'the capped panel scrolls internally instead of clipping rows');
    // The cap scopes to exactly the three placement-clamped overlays:
    // the group ends at .plexiscript-ux-hover and opens at completions.
    const groupAt = css.indexOf('.plexiscript-ux-completions');
    const groupEnd = css.indexOf('.plexiscript-ux-hover');
    assert.ok(groupAt !== -1 && groupEnd > groupAt, 'ux overlay group selectors present');
    assert.match(
        css.slice(groupAt, groupEnd),
        /^\.plexiscript-ux-completions,\s*\.plexiscript-ux-signature,\s*$/,
        'group is completions + signature + hover only',
    );
});

test('placement contract is unchanged and now satisfiable', () => {
    // positionNearCaret still clamps by measured size; what changed is
    // that the measured height can no longer exceed viewport - 16px.
    assert.match(uxJs, /export function resolveNearCaretPosition\(/);
    assert.match(uxJs, /width:\s*window\.innerWidth,\s*height:\s*window\.innerHeight/);
    assert.ok(
        uxJs.indexOf('positionNearCaret(el)') > uxJs.indexOf('plexiscript-ux-completions'),
        'completions are still placed through positionNearCaret',
    );
    // Panels with their own authored caps are not swept into the group.
    assert.match(commitPanel, /max-height:\s*70vh\s*;/, 'commit panel keeps its own cap');
    assert.doesNotMatch(overlay, /overflow-y\s*:/,
        'the shared overlay base gains no scrollport (scoped rule only)');
});

test('scalar geometry: capped panels end inside short viewports', () => {
    // Top is floored at the placement margin; bottom = margin + cap.
    for (const viewportH of [320, 360, 400]) {
        const cap = viewportH - 16;
        assert.ok(margin + cap <= viewportH - margin,
            `at ${viewportH}px tall the capped panel bottom lands inside the viewport`);
    }
    // Tall viewport: the cap is viewport-relative, so a 900px-tall
    // window offers 884px - above the floored panel height, i.e. the
    // authored content height is unchanged there.
    assert.ok(900 - 16 > 446, 'tall viewports are unaffected by the cap');
    // The scrollport that remains at 320px tall is still usable:
    // cap 304px minus vertical padding and borders is 278px.
    assert.equal(320 - 16 - 2 * padding - 2 * border, 278);
    assert.ok(320 - 16 - (2 * padding + 2 * border) > 0,
        'list never collapses to zero height at 320px tall');
});

test('the fix is geometry-only: no colour or type declarations added', () => {
    assert.doesNotMatch(uxGroup, /\bcolor\s*:/, 'no ink declaration added');
    assert.doesNotMatch(uxGroup, /\bfont-size\s*:/, 'no type declaration added');
    assert.doesNotMatch(uxGroup, /\bbackground\s*:/, 'no fill declaration added');
});
