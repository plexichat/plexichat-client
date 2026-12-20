/**
 * Short-viewport guard for the command-palette combobox listbox
 * (.pcx-command-list in src/css/components/command-palette.css).
 *
 * ui/command-palette.js emits .pcx-command-list as the role=listbox
 * popup of the role=combobox search input (aria-autocomplete="list"),
 * inside the shared dialog: .pcx-dialog-panel caps at max-height: 90vh
 * with overflow: hidden and .pcx-dialog-body scrolls
 * (src/css/components/modals.css). The list carried a bare
 * `max-height: 320px`, which alone exceeds the 224px a 240px-tall
 * viewport offers between the 8px gutters - and the 216px the 90vh
 * panel itself offers at that height - pushing the last command rows
 * past the panel's clipped edge behind a second, body-level
 * scrollport on short viewports.
 *
 * Fix: cap the preferred 320px to the viewport minus both gutters
 * (vh fallback, then dvh; the components/context-menu.css treatment
 * the capped .mention-autocomplete, .slash-command-menu and
 * .search-suggestions follow), keeping overflow-y: auto so every row
 * stays reachable in the list's own scrollport. Tall geometry is
 * unchanged.
 *
 * Reads the stylesheets and the builder as text - scalar assertions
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

const css = stripComments(read('src/css/components/command-palette.css'));
const modalsCss = stripComments(read('src/css/components/modals.css'));
const paletteJs = read('src/js/ui/command-palette.js');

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

const list = blockFor(css, '.pcx-command-list');
const ceiling = Number(list.match(/max-height:\s*min\(([0-9.]+)px,/)?.[1]);

test('non-vacuity: the uncapped 320px ceiling exceeds the short-viewport offer', () => {
    assert.equal(ceiling, 320, 'preferred max-height ceiling preserved');
    assert.ok(320 > 240 - 16,
        'bare 320px ceiling exceeds the 224px a 240px-tall viewport offers');
    assert.ok(320 > 240 * 0.9,
        'bare 320px ceiling exceeds the 216px the 90vh dialog panel offers');
    assert.match(blockFor(modalsCss, '.pcx-dialog-panel'), /max-height:\s*90vh\s*;/,
        'dialog panel caps at 90vh');
    assert.match(blockFor(modalsCss, '.pcx-dialog-panel'), /overflow:\s*hidden\s*;/,
        'dialog panel clips overflow');
    assert.ok(paletteJs.includes("list.className = 'pcx-command-list'"),
        'builder emits the live .pcx-command-list element');
    assert.ok(paletteJs.includes("list.setAttribute('role', 'listbox')"),
        'the list is the combobox listbox');
    assert.ok(paletteJs.includes("search.setAttribute('role', 'combobox')")
        && paletteJs.includes("search.setAttribute('aria-autocomplete', 'list')"),
        'the search input owns the combobox/autocomplete contract');
});

test('the command list height is capped to the viewport, not bare', () => {
    assert.equal(/max-height:\s*320px\s*;/.test(list), false,
        'no bare 320px height ceiling left in the rule');
    assert.match(
        list,
        /max-height:\s*min\(320px,\s*calc\(100vh\s*-\s*16px\)\)\s*;/,
        'vh fallback caps the preferred 320px ceiling to the viewport',
    );
    assert.match(
        list,
        /max-height:\s*min\(320px,\s*calc\(100dvh\s*-\s*16px\)\)\s*;/,
        'dvh cap follows the vh fallback, as in context-menu.css',
    );
    assert.ok(list.indexOf('100vh') < list.indexOf('100dvh'),
        'the vh declaration precedes the dvh one as the fallback');
    assert.match(list, /overflow-y:\s*auto\s*;/,
        'the capped list scrolls internally instead of clipping rows');
});

test('scalar geometry: the capped height fits short viewports, tall unchanged', () => {
    for (const viewportH of [240, 320, 480]) {
        const cap = Math.min(ceiling, viewportH - 16);
        assert.ok(cap <= viewportH - 16,
            `at ${viewportH}px tall the capped height fits between the gutters`);
        assert.ok(cap < viewportH, 'cap is always shorter than the viewport');
    }
    assert.equal(Math.min(ceiling, 1080 - 16), 320,
        'a tall viewport keeps the 320px preferred ceiling');
});
