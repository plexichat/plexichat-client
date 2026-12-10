/**
 * WCAG AA regression for the active Delete Server rail tab.
 *
 * `server-settings-ui.js` renders the Delete Server tab as
 * `.settings-tab.danger`, and `selectServerSettingsTab()` toggles `.active`
 * onto whichever tab is selected, so the danger tab regularly carries both
 * classes at once. In sidebar.css the `.danger` rule was declared after the
 * `.active` rule at equal specificity (three classes each): its
 * `--error` ink won over the active rule's on-accent ink while `.active`
 * kept the accent fill. Error ink on the accent fill lands at ~1.0-2.0:1
 * across the accent variants -- below AA for the 14px label -- and the
 * `currentcolor` selection bar faded with the ink.
 *
 * The fix restores `--color-primary-contrast` (the documented on-accent ink)
 * for the combined `.danger.active` state at higher specificity, with a
 * hover companion that returns to error ink because `.danger:hover`
 * replaces the accent fill with a translucent tint; the forced-colors block
 * in servers.css lists the combined selector explicitly so HighlightText
 * wins there too. Scalar/string assertions only -- no DOM construction.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
const sidebar = read('src/css/layout/sidebar.css');
const servers = read('src/css/features/servers.css');
const vars = read('src/css/base/variables.css');
const uiJs = read('src/js/modules/servers/parts/server-settings-ui.js');
const tabsJs = read('src/js/modules/servers/parts/server-settings-tabs.js');
const entryMain = read('src/css/entry-main.css');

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

const BASE = '.server-settings-nav .settings-tab';
const ACTIVE = `${BASE}.active`;
const DANGER = `${BASE}.danger`;
const DANGER_ACTIVE = `${BASE}.danger.active`;

test('the Delete Server tab can carry .danger and .active at once', () => {
    assert.equal(
        uiJs.includes('class="settings-tab danger" data-tab="delete"'), true,
        'the delete rail tab is rendered with the danger class',
    );
    assert.equal(tabsJs.includes("tab.classList?.toggle?.('active', isSelected);"), true,
        'selecting any tab toggles .active onto it, danger included');
});

test('pre-fix cascade: danger ink followed active at equal specificity', () => {
    // Non-vacuity: .danger and .active carry the same class count, and the
    // danger rule sat later in the sheet, so its ink beat the on-accent ink.
    const classCount = (sel) => (sel.match(/\./g) || []).length;
    assert.equal(classCount(ACTIVE), classCount(DANGER));
    assert.equal(sidebar.indexOf(`${DANGER} {`) > sidebar.indexOf(`${ACTIVE} {`), true,
        'the danger rule followed the active rule');
    assert.match(ruleFor(sidebar, ACTIVE), /background:\s*var\(--accent\)\s*;/);
    assert.match(ruleFor(sidebar, ACTIVE), /color:\s*var\(--color-primary-contrast\)\s*;/);
    assert.match(ruleFor(sidebar, DANGER), /color:\s*var\(--error\)\s*;/);
});

test('the combined danger+active state restores the on-accent ink', () => {
    const combined = ruleFor(sidebar, DANGER_ACTIVE);
    assert.match(combined, /color:\s*var\(--color-primary-contrast\)\s*;/,
        'the label returns to the AA-safe on-accent ink');
    assert.equal(/background\s*:/.test(combined), false,
        'the accent fill from .active is untouched');
    assert.equal(
        (DANGER_ACTIVE.match(/\./g) || []).length >
            (ACTIVE.match(/\./g) || []).length,
        true,
        'the combined selector outranks both single-state rules',
    );
    assert.equal(sidebar.indexOf(`${DANGER_ACTIVE} {`) > sidebar.indexOf(`${DANGER}:hover {`), true,
        'the combined rule follows the danger hover rule');
});

test('hovering the active danger tab keeps readable error ink', () => {
    const hover = ruleFor(sidebar, `${DANGER_ACTIVE}:hover`);
    assert.match(hover, /color:\s*var\(--error\)\s*;/,
        'on the danger tint the ink is error again, not the on-accent ink');
    const dangerHover = ruleFor(sidebar, `${DANGER}:hover`);
    assert.match(dangerHover, /background:\s*color-mix\(in srgb, var\(--error\) 12%, transparent\)\s*;/,
        'the danger hover tint itself is unchanged');
});

test('idle danger and non-danger active states are unchanged', () => {
    assert.match(ruleFor(sidebar, DANGER), /color:\s*var\(--error\)\s*;/,
        'an unselected danger tab keeps its error ink');
    const active = ruleFor(sidebar, ACTIVE);
    assert.equal(active.includes('background: var(--accent);'), true);
    assert.equal(active.includes('box-shadow: inset 3px 0 0 currentcolor;'), true,
        'the selection bar stays and now paints in the restored ink');
    assert.equal(/\b(?:padding|margin|width|height|display|position|font-size|gap)\s*:/.test(ruleFor(sidebar, DANGER_ACTIVE)), false,
        'the combined rule changes no geometry');
});

test('forced-colors redraws the combined state with HighlightText', () => {
    assert.equal(
        servers.includes(`${DANGER_ACTIVE},`),
        true,
        'the forced-colors active-tab block lists the danger+active selector',
    );
    const blockStart = servers.indexOf('@media (forced-colors: active)');
    const selectorAt = servers.indexOf(`${DANGER_ACTIVE},`);
    assert.equal(selectorAt > blockStart, true, 'the selector sits inside that block area');
    assert.match(servers.slice(blockStart), /color:\s*HighlightText\s*;/,
        'the forced-colors block still paints HighlightText');
});

test('forced-colors redraws the hovered combined state with HighlightText', () => {
    // The normal-theme hover companion (.danger.active:hover -> --error on
    // the danger tint) carries one more pseudo-class than the plain
    // combined selector listed in the forced-colors block, so it outranked
    // HighlightText there: its --error ink was forced to CanvasText on the
    // Highlight fill, the same unreadable pairing the plain-state listing
    // was added to prevent. The hover selector must be listed explicitly;
    // at equal specificity to the author hover rule it wins by import
    // order (servers.css is imported after sidebar.css in entry-main.css).
    const hoverSelector = `${DANGER_ACTIVE}:hover`;
    assert.equal(
        servers.includes(`${hoverSelector},`),
        true,
        'the forced-colors active-tab block lists the hovered danger+active selector',
    );
    const blockStart = servers.indexOf('@media (forced-colors: active)');
    const blockEnd = servers.indexOf('\n}', blockStart);
    const selectorAt = servers.indexOf(`${hoverSelector},`);
    assert.equal(selectorAt > blockStart && selectorAt < blockEnd, true,
        'the hover selector sits inside the forced-colors block');
    assert.match(servers.slice(blockStart, blockEnd), /color:\s*HighlightText\s*;/,
        'the forced-colors block paints HighlightText for the hovered state too');
    assert.equal(
        entryMain.indexOf(`@import './layout/sidebar.css';`) <
            entryMain.indexOf(`@import './features/servers.css';`),
        true,
        'servers.css follows sidebar.css, so the equal-specificity listing wins',
    );
    assert.match(ruleFor(sidebar, hoverSelector), /color:\s*var\(--error\)\s*;/,
        'the normal-theme hover companion itself is unchanged');
});

test('the on-accent ink token is the documented AA-safe label colour', () => {
    assert.match(vars, /--color-primary-contrast:\s*oklch\(0% 0 0deg\)/,
        'the token the combined state now uses is defined');
});
