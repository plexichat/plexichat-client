/**
 * WCAG 1.4.10 reflow guard for the create-server template picker.
 *
 * `#create-server-modal .modal-content` is 90% wide with 24px (`--space-lg`)
 * padding and `contain: layout paint`. Its "Choose a Template" picker is a
 * fixed three-column `.server-templates` grid (`repeat(3, 1fr)`, gap
 * `--space-sm`) of `.template-card` tiles padded with `--space-md`. At the
 * 320px CSS width produced by 400% zoom the content box is ~240px, but each
 * `1fr` track has an auto minimum of ~86px (32px card padding plus an
 * unbreakable word such as "Marketing" or "Business"), so the three tracks
 * plus two gaps need ~280px. The grid pushes past the modal's paint-
 * containment edge and clips the last card. No responsive rule existed.
 *
 * The fix stacks the tiles into one column below the mobile breakpoint. It
 * lives in modals-deferred.css beside the base grid because the deferred
 * bundle loads after the blocking entry-main bundle: the same rule in
 * utilities/responsive.css lost the cascade to the base rule and never
 * applied. Every rule is media-query scoped, so the desktop three-column grid
 * is unchanged.
 *
 * Read the stylesheets directly — string/scalar/boolean assertions only, no
 * DOM and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

function load(name) {
    const url = fileURLToPath(new URL(`../../src/css/${name}`, import.meta.url));
    return fs.readFileSync(url, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

const responsive = load('utilities/responsive.css');
const deferred = load('components/modals-deferred.css');
const modals = load('components/modals.css');
const variables = load('base/variables.css');

/**
 * Declaration block for an exact selector in a stylesheet. The selector must
 * start its own line: a plain substring search also matches a longer compound
 * selector that merely ends with it (`.template-option input:focus-visible +
 * .template-card`), which yields the wrong rule's declarations.
 */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = source.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`));
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return source.slice(open + 1, close);
}

/** Whole at-rule (including its prelude) matched by its opening text. */
function atRule(source, marker) {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing at-rule: ${marker}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}') {
            depth--;
            if (depth === 0) return { text: source.slice(start, i + 1), body: source.slice(open + 1, i) };
        }
    }
    assert.fail(`unbalanced at-rule: ${marker}`);
}

/** Resolve one level of `var(--token)` indirection in the spacing/type scale. */
function tokenPx(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    const value = match[1].trim();
    if (value.startsWith('var(')) {
        const inner = value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2);
        return tokenPx(inner);
    }
    if (value.endsWith('rem')) {
        return Number.parseFloat(value) * 16;
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

const narrow = atRule(deferred, '@media (width <= 768px)');

test('desktop template picker keeps its fixed three-column grid', () => {
    const grid = blockFor(deferred, '.server-templates');
    assert.match(grid, /grid-template-columns:\s*repeat\(3,\s*1fr\)/);
    assert.match(blockFor(deferred, '.template-card'), /padding:\s*var\(--space-md\)/);
    const modal = blockFor(modals, '.modal-content');
    assert.match(modal, /width:\s*90%/);
    assert.match(modal, /contain:\s*layout paint/);
    assert.equal(tokenPx('space-lg'), 24);
    assert.equal(tokenPx('space-sm'), 8);
    assert.equal(tokenPx('space-md'), 16);
    assert.equal(tokenPx('text-xs'), 12);
});

test('the 320px three-column tracks exceed the modal paint-containment edge', () => {
    const content = 320 * 0.9 - 2 * tokenPx('space-lg'); // 288 - 48 = 240px
    const idealTrack = (content - 2 * tokenPx('space-sm')) / 3; // (240 - 16) / 3 = ~74.67px
    assert.equal(content, 240);
    assert.ok(idealTrack > 74 && idealTrack < 75);

    // Each 1fr track has an auto (min-content) minimum. The card contributes
    // 2 * --space-md padding plus its longest unbreakable word ("Marketing",
    // 9 chars). At --text-xs (12px) a conservative 0.5em glyph advance needs
    // 9 * 0.5 * 12 = 54px, so a card cannot shrink below 32 + 54 = 86px and
    // the grid needs 3 * 86 + 2 * 8 = 274px, overflowing the 240px content box.
    const cardInner = idealTrack - 2 * tokenPx('space-md'); // ~42.67px
    const longestWordPx = 9 * 0.5 * tokenPx('text-xs'); // 54px
    assert.ok(longestWordPx > cardInner);
    const cardMin = 2 * tokenPx('space-md') + longestWordPx; // 86px
    const gridMin = 3 * cardMin + 2 * tokenPx('space-sm'); // 274px
    assert.equal(cardMin, 86);
    assert.equal(gridMin, 274);
    assert.ok(gridMin > content);
});

test('narrow rule stacks the template tiles into one column', () => {
    const grid = blockFor(narrow.body, '.server-templates');
    assert.match(grid, /grid-template-columns:\s*1fr\s*;/);
    assert.doesNotMatch(grid, /repeat\(3,\s*1fr\)/);
});

test('the stacking rule is media-scoped, so the desktop grid is untouched', () => {
    const outside = deferred.replace(narrow.text, '');
    const blocks = [...outside.matchAll(/\.server-templates\s*\{([^}]*)\}/g)].map((match) => match[1]);
    assert.equal(blocks.length, 1, 'only the base desktop grid may remain outside the narrow block');
    assert.match(blocks[0], /grid-template-columns:\s*repeat\(3,\s*1fr\)/);
    // The always-loaded bundle must not repeat an override that cannot win.
    assert.doesNotMatch(responsive, /\.server-templates\s*\{/);
});
