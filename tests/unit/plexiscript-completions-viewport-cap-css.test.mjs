/**
 * The runpanel IntelliSense popup (.plexiscript-completions, built by
 * showCompletions() in runpanel.js) must stay inside narrow/short
 * viewports.
 *
 * Unlike the intellisense-ux overlays - which are placed by
 * positionNearCaret()/resolveNearCaretPosition() and had their heights
 * capped in plexiscript-ux-overlay-height-cap-css.test.mjs - this popup
 * is placed with no clamp or flip at all:
 *
 *   popup.style.left = rect.left + "px";
 *   popup.style.top = (rect.top + 20) + "px";
 *
 * Its stylesheet carried a bare `min-width: 220px` with no max-width
 * (so on a 200px-wide viewport the used width was forced to 220px -
 * wider than the viewport - and the right edge ran off-screen) and a
 * bare `max-height: 260px` that is not viewport-relative (on a
 * 240px-tall viewport the 260px ceiling alone exceeds the 224px
 * between the 8px gutters, so rows at the bottom sat past the fold
 * with no way to scroll the fixed popup into view).
 *
 * Fix: cap the floor with min(220px, calc(100vw - 16px)), add
 * max-width: calc(100vw - 16px), and cap the height to the smaller of
 * the old 260px ceiling and the viewport minus both 8px gutters
 * (vh fallback first, then dvh) - the components/context-menu.css
 * treatment the PlexiStash card menu follows (WCAG 1.4.10 reflow).
 * overflow-y: auto was already present and is retained.
 *
 * Reads the stylesheet and the builder as text - scalar assertions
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

const css = stripComments(read('src/css/features/plexiscript.css'));
const runpanelJs = read('src/js/plexiscript/runpanel.js');

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

const popup = blockFor(css, '.plexiscript-completions');
const item = blockFor(css, '.plexiscript-completion-item');

// The builder anchors the popup at the editor's top-left with no
// clamp/flip helpers in the placement segment.
const fnStart = runpanelJs.indexOf('function showCompletions()');
assert.notEqual(fnStart, -1, 'showCompletions builder not found');
const fnEnd = runpanelJs.indexOf('function insertCompletion', fnStart);
assert.notEqual(fnEnd, -1, 'showCompletions end not found');
const builder = runpanelJs.slice(fnStart, fnEnd);

// The 220px preferred floor and 260px height ceiling, read from the
// capped declarations.
const minWidthFloor = popup.match(/min-width:\s*min\(([0-9.]+)px,/);
assert.ok(minWidthFloor, 'capped min-width floor not found');
const minWidthPx = Number(minWidthFloor[1]);
const maxHeightCeiling = popup.match(/max-height:\s*min\(([0-9.]+)px,\s*calc\(100vh/);
assert.ok(maxHeightCeiling, 'capped max-height ceiling not found');
const maxHeightPx = Number(maxHeightCeiling[1]);

test('non-vacuity: the uncapped popup overflows narrow and short viewports', () => {
    assert.match(builder, /popup\.style\.left\s*=\s*rect\.left\s*\+\s*"px"/,
        'builder places the popup at the editor left edge');
    assert.match(builder, /popup\.style\.top\s*=\s*\(rect\.top\s*\+\s*20\)/,
        'builder places the popup 20px below the editor top');
    assert.doesNotMatch(builder, /clamp|resolveNearCaret|Math\.min\(.*inner/,
        'builder applies no viewport clamp or flip');
    assert.match(builder, /suggestCompletions\(state\.language,\s*prefix,\s*20\)/,
        'popup lists 20 suggestions');
    assert.equal(minWidthPx, 220, 'preferred min-width floor');
    assert.equal(maxHeightPx, 260, 'preferred max-height ceiling');
    assert.match(item, /padding:\s*4px\s+8px\s*;/, 'row padding is 4px vertical');
    // Width: the bare 220px floor forced a 220px used width, wider
    // than a 200px viewport itself (the editor left edge is >= 0).
    assert.ok(minWidthPx > 200 - 16,
        '220px floor exceeds the 184px a 200px viewport offers between gutters');
    assert.equal(minWidthPx - 200, 20,
        'the uncapped popup was 20px wider than a 200px viewport');
    // Height: the bare 260px ceiling exceeds the 224px a 240px-tall
    // viewport offers between the 8px gutters.
    assert.ok(maxHeightPx > 240 - 16,
        '260px ceiling exceeds the 224px a 240px viewport offers between gutters');
});

test('the completions popup is capped to the viewport on both axes', () => {
    assert.match(popup, /position:\s*fixed\s*;/, 'popup stays fixed-positioned');
    assert.match(
        popup,
        /min-width:\s*min\(220px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/,
        'the 220px floor is capped so it cannot exceed a narrow viewport',
    );
    assert.match(
        popup,
        /max-width:\s*calc\(100vw\s*-\s*16px\)\s*;/,
        'used width leaves 8px gutters left and right',
    );
    assert.match(
        popup,
        /max-height:\s*min\(260px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback caps the old 260px ceiling to the viewport',
    );
    assert.match(
        popup,
        /max-height:\s*min\(260px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(
        popup.indexOf('100vh') < popup.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback',
    );
    assert.match(popup, /overflow-y:\s*auto\s*;/,
        'the capped popup scrolls internally instead of clipping rows');
    assert.match(popup, /padding:\s*4px\s*;/,
        'popup padding is unchanged by the cap');
});

test('scalar geometry: capped sizes fit narrow/short and preserve wide/tall', () => {
    for (const viewportW of [200, 320, 640]) {
        const widthCap = Math.min(minWidthPx, viewportW - 16);
        assert.ok(widthCap <= viewportW - 16,
            `at ${viewportW}px wide the used width fits between the gutters`);
        assert.ok(widthCap <= minWidthPx,
            `at ${viewportW}px wide the width never exceeds the old 220px floor`);
    }
    for (const viewportH of [240, 320, 800]) {
        const heightCap = Math.min(maxHeightPx, viewportH - 16);
        assert.ok(heightCap <= viewportH - 16,
            `at ${viewportH}px tall the used height fits between the gutters`);
    }
    // Wide/tall viewports keep the author's original ceilings.
    assert.equal(Math.min(minWidthPx, 1920 - 16), 220,
        'a 1920px viewport keeps the 220px floor');
    assert.equal(Math.min(maxHeightPx, 1080 - 16), 260,
        'a 1080px viewport keeps the 260px ceiling');
});
