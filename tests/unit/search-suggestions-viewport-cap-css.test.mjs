/**
 * Short-viewport guard for the message-search suggestion menu
 * (.search-suggestions in src/css/features/voice.css).
 *
 * message-ui-search.js emits #search-suggestions as the combobox popup
 * listbox and anchors it below the search input (`top: 100%` in the CSS,
 * margin-top 4px) inside the max-height: 90vh modal, with no flip. The
 * menu carried a bare `max-height: 160px`, which alone meets or exceeds
 * the height a short viewport offers between the 8px gutters (160px at a
 * 176px-tall viewport, less below that), pushing the last suggestion
 * rows past the modal's clipped bottom edge on short viewports.
 *
 * Fix: cap the preferred 160px to the viewport minus both gutters
 * (vh fallback, then dvh; the components/context-menu.css treatment the
 * capped .mention-autocomplete, .slash-command-menu and
 * .plexisum-formula-suggest follow), keeping overflow-y: auto so every
 * row stays reachable (WCAG 1.4.10 reflow). Tall geometry is unchanged.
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

const css = stripComments(read('src/css/features/voice.css'));
const searchJs = read('src/js/modules/messages/message-ui-search.js');

/** Declaration block for an exact single selector (first rule). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced CSS block for ${selector}`);
}

const menu = blockFor(css, '.search-modal-content .search-suggestions');
const ceiling = Number(menu.match(/max-height:\s*min\(([0-9.]+)px,/)?.[1]);

test('non-vacuity: the uncapped 160px ceiling meets the short-viewport offer', () => {
    assert.equal(ceiling, 160, 'preferred max-height ceiling preserved');
    assert.ok(160 >= 176 - 16,
        'bare 160px ceiling meets the 160px a 176px-tall viewport offers');
    assert.ok(160 > 160 - 16,
        'bare 160px ceiling exceeds the 144px a 160px-tall viewport offers');
    assert.match(menu, /top:\s*100%\s*;/,
        'menu anchors below the search input with no flip');
    assert.ok(searchJs.includes('id="search-suggestions"'),
        'builder emits the live #search-suggestions listbox');
});

test('the suggestion menu height is capped to the viewport, not bare', () => {
    assert.equal(/max-height:\s*160px\s*;/.test(menu), false,
        'no bare 160px height ceiling left in the rule');
    assert.match(
        menu,
        /max-height:\s*min\(160px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback caps the preferred 160px ceiling to the viewport',
    );
    assert.match(
        menu,
        /max-height:\s*min\(160px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(menu.indexOf('100vh') < menu.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback');
    assert.match(menu, /overflow-y:\s*auto\s*;/,
        'the capped menu scrolls internally instead of clipping rows');
    assert.match(menu, /left:\s*0;\s*right:\s*0\s*;/,
        'menu spans the input width, so no min-width floor can overflow');
});

test('scalar geometry: the capped height fits short viewports, tall unchanged', () => {
    for (const viewportH of [160, 176, 240, 320]) {
        const cap = Math.min(ceiling, viewportH - 16);
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
        assert.ok(cap < viewportH, 'cap is always shorter than the viewport');
    }
    assert.equal(Math.min(ceiling, 1080 - 16), 160,
        'a tall viewport keeps the 160px preferred ceiling');
});
