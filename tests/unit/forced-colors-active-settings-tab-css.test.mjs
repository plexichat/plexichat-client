/**
 * Windows High Contrast / `forced-colors: active` active-settings-tab regression.
 *
 * `.settings-tab.active` (plus the sibling `.server-settings-tabs button.active`
 * and `.server-join-tab.active`) marks the selected tab only with an author
 * background (`--bg-tertiary` / `--bg-secondary`); the base rules set
 * `border: none` and there is no box-shadow. forced-colors collapses author
 * backgrounds to the system Canvas colour, so the active tab becomes visually
 * identical to its siblings and the selection disappears. servers.css now
 * redraws the active tab with the Highlight / HighlightText system colours plus
 * a CanvasText bottom edge inside a forced-colors block, leaving the normal
 * theme alone.
 *
 * The server-settings rail tab is the same element under a stronger base
 * rule: sidebar.css paints `.server-settings-nav .settings-tab.active`
 * with an `--accent` fill, contrast ink and an inset bar at three-class
 * specificity, which beats the generic two-class redraw above despite
 * servers.css importing later, so that redraw never applied to the rail
 * (the `.danger.active` sibling was already listed explicitly). The rail
 * selector is therefore listed explicitly in the forced-colors block.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/servers.css', import.meta.url),
    'utf8',
);
const sidebarCss = readFileSync(
    new URL('../../src/css/layout/sidebar.css', import.meta.url),
    'utf8',
);
const uiJs = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
    'utf8',
);

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${selector} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

/** Declaration body of the active-tab `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const marker = '@media (forced-colors: active)';
    let start = source.indexOf(marker);
    assert.notEqual(start, -1,
        'expected a forced-colors media block in servers.css');
    while (start !== -1) {
        const open = source.indexOf('{', start);
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) {
                    const body = source.slice(open + 1, i);
                    if (body.includes('.settings-tab.active')) return body;
                    break;
                }
            }
        }
        start = source.indexOf(marker, start + 1);
    }
    throw new Error('active-tab forced-colors media block not found');
}

const activeSelectors = [
    '.server-settings-tabs button.active',
    '.settings-tab.active',
    '.server-join-tab.active',
];

test('normal-theme active tabs are background-only with no surviving edge', () => {
    for (const selector of activeSelectors) {
        const active = ruleFor(css, selector);
        assert.equal(/background:\s*var\(--bg-(?:tertiary|secondary)\)\s*;/.test(active), true,
            `${selector} relies on an author background token`);
        assert.equal(/(^|[^-])border(-[a-z]+)?\s*:/.test(active), false,
            `${selector} has no real border to survive forced-colors`);
        assert.equal(/box-shadow\s*:/.test(active), false,
            `${selector} has no box-shadow to survive forced-colors`);
    }
});

test('forced-colors redraws active tabs with system colours and an edge', () => {
    const block = forcedColorsBlock(css);

    for (const selector of activeSelectors) {
        assert.equal(block.includes(selector), true,
            `${selector} is covered by the forced-colors rule`);
    }
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-bottom:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a CanvasText edge keeps the selected tab distinct even on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('server-settings rail tab is redrawn at its own specificity', () => {
    const railSelector = '.server-settings-nav .settings-tab.active';
    const rail = ruleFor(sidebarCss, railSelector);

    assert.equal(uiJs.includes('<nav class="server-settings-nav"'), true,
        'server-settings-ui.js renders the rail nav');
    assert.equal(uiJs.includes('class="settings-tab active" data-tab="overview"'), true,
        'the current rail tab carries .settings-tab.active inside that nav');
    assert.equal(rail.includes('background: var(--accent);'), true,
        'the rail base fill is an author colour that collapses to Canvas');
    assert.equal(rail.includes('color: var(--color-primary-contrast);'), true,
        'the rail base ink is an author colour token');
    assert.equal(/box-shadow:\s*inset 3px 0 0 currentcolor\s*;/.test(rail), true,
        'the rail selection bar is a box-shadow forced-colors strips');

    const block = forcedColorsBlock(css);
    assert.equal(block.includes(`${railSelector},`), true,
        'the forced-colors block lists the rail selector at matching specificity');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight redraws the rail tab once its selector matches at equal specificity');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'rail ink stays legible on the Highlight fill');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const mediaIndex = css.indexOf('@media (forced-colors: active)');
    for (const selector of activeSelectors) {
        const baseIndex = css.indexOf(`${selector} {`);
        assert.equal(mediaIndex > baseIndex, true,
            `${selector}: the forced-colors block must come after the base rule`);
        assert.equal(
            /background:\s*var\(--bg-(?:tertiary|secondary)\)\s*;/.test(ruleFor(css, selector)),
            true,
            `${selector}: the base rule still uses its original theme token`,
        );
    }
});
