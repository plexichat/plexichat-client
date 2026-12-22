/**
 * PlexiSuite shell RTL guard.
 *
 * The suite shell is the app-wide chrome of the standalone suite page (and the
 * embedded overlay): a navigation rail, a top bar, a ribbon, the app picker and
 * the command palette. Under `dir=rtl` the flex rows reverse - the rail moves to
 * the right and the ribbon runs right-to-left - but several edges were authored
 * physically: the rail divider was `border-right`, the active rail item and the
 * active palette row pinned an inset `left` bar, ribbon groups separated with
 * `border-right`, the top-bar actions and the trailing ribbon group were pushed
 * with `margin-left: auto`, the settings menu was anchored with `right: 0`, and
 * the app picker opened at `left: 84px` from the *left* viewport edge instead of
 * beside the rail it belongs to.
 *
 * Those edges are the leading/trailing edge only while the direction is LTR.
 * Logical properties (`border-inline-*`, `margin-inline-*`, `inset-inline-*`,
 * `padding-inline`, `text-align: start`) resolve to the identical declarations
 * in LTR and follow the writing direction when it flips; the two inset box
 * shadows (which have no logical form) get explicit `[dir="rtl"]` mirrors.
 * No-op for today's LTR-only UI, correct once a direction is set.
 *
 * Scalar/string assertions only -- reads the stylesheet as text, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(
    new URL('../../src/css/layout/suite-shell.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Declaration blocks for an exact selector prelude, in source order. The
 * prelude must start a rule (line start) and be followed by `{`, so
 * `.suite-rail` does not match `.suite-rail-brand` or `.suite-rail-item`.
 * Whitespace in the selector matches any run of whitespace in the source, so
 * comma-separated preludes spanning lines can be looked up too.
 */
function blocksFor(css, selector) {
    const escaped = selector
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\s+/g, '\\s+');
    const re = new RegExp(`(?:^|\\n)[ \\t]*${escaped}[ \\t]*\\{`, 'g');
    const blocks = [];
    let match;
    while ((match = re.exec(css)) !== null) {
        const open = css.indexOf('{', match.index);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
        blocks.push(css.slice(open + 1, close));
        re.lastIndex = close;
    }
    assert.notEqual(blocks.length, 0, `missing CSS rule: ${selector}`);
    return blocks;
}

function blockFor(css, selector) {
    return blocksFor(css, selector)[0];
}

test('rail divider sits on the inline end', () => {
    const rail = blockFor(source, '.suite-rail');
    assert.match(rail, /border-inline-end:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(rail, /(?:^|[;\s])border-right\s*:/);
});

test('rail item labels align to the inline start', () => {
    const item = blockFor(source, '.suite-rail-item');
    assert.match(item, /text-align:\s*start\s*;/);
    assert.doesNotMatch(item, /text-align:\s*left\s*;/);
});

test('active rail marker mirrors to the inline start under RTL', () => {
    const active = blockFor(source, '.suite-rail-item.active');
    assert.match(active, /box-shadow:\s*inset 3px 0 0 var\(--accent-ink\)\s*;/);
    const mirrored = blockFor(source, '[dir="rtl"] .suite-rail-item.active');
    assert.match(
        mirrored,
        /box-shadow:\s*inset -3px 0 0 var\(--accent-ink\)\s*;/,
        'the active-app bar must follow the rail edge when the rail flips',
    );
});

test('top-bar actions are pushed to the inline end', () => {
    const actions = blockFor(source, '.suite-topbar-actions');
    assert.match(actions, /margin-inline-start:\s*auto\s*;/);
    assert.doesNotMatch(actions, /(?:^|[;\s])margin-left\s*:/);
});

test('ribbon app chip pads and separates on the logical sides', () => {
    const chip = blockFor(source, '.suite-ribbon-app');
    assert.match(chip, /padding-inline:\s*4px 16px\s*;/);
    assert.match(chip, /margin-inline-end:\s*4px\s*;/);
    assert.match(chip, /border-inline-end:\s*1px solid var\(--border\)\s*;/);
    assert.doesNotMatch(
        chip,
        /(?:^|[;\s])(?:padding-left|padding-right|margin-right|border-right)\s*:/,
    );
});

test('ribbon group separators follow the writing direction', () => {
    const group = blockFor(source, '.suite-ribbon-group');
    assert.match(group, /border-inline-end:\s*1px solid var\(--border\)\s*;/);

    const last = blockFor(source, '.suite-ribbon-group:last-child');
    assert.match(last, /border-inline-end:\s*0\s*;/);

    const trailing = blockFor(source, '.suite-ribbon-group-right');
    assert.match(trailing, /margin-inline-start:\s*auto\s*;/);
    assert.doesNotMatch(trailing, /(?:^|[;\s])margin-left\s*:/);
});

test('settings menu anchors to the inline end of its trigger', () => {
    const menu = blockFor(source, '.suite-settings-menu');
    assert.match(menu, /inset-inline-end:\s*0\s*;/);
    assert.doesNotMatch(menu, /(?:^|[;\s])right\s*:/);

    const rows = blockFor(source, '.suite-settings-menu a, .suite-settings-menu button');
    assert.match(rows, /text-align:\s*start\s*;/);
    assert.doesNotMatch(rows, /text-align:\s*left\s*;/);
});

test('app picker opens beside the rail on the writing-direction side', () => {
    const [base, tablet, phone] = blocksFor(source, '.suite-app-picker');

    assert.match(base, /inset-inline-start:\s*84px\s*;/);
    assert.doesNotMatch(base, /(?:^|[;\s])left\s*:/);

    assert.match(tablet, /inset-inline-start:\s*68px\s*;/);
    assert.doesNotMatch(tablet, /(?:^|[;\s])left\s*:/);

    assert.match(phone, /inset-inline:\s*8px\s*;/);
    assert.doesNotMatch(phone, /(?:^|[;\s])(?:left|right)\s*:/);
});

test('app picker tile copy aligns to the inline start', () => {
    const tile = blockFor(source, '.suite-app-picker-app');
    assert.match(tile, /text-align:\s*start\s*;/);
    assert.doesNotMatch(tile, /text-align:\s*left\s*;/);
});

test('suite workspace pane drops its physical side borders', () => {
    const workspace = blockFor(source, '.suite-page .plexisum-workspace.plexisuite-domain-workspace');
    assert.match(workspace, /border-inline:\s*0\s*;/);
    assert.doesNotMatch(workspace, /(?:^|[;\s])border-(?:left|right)\s*:/);
});

test('command palette rows and their active marker follow the direction', () => {
    const row = blockFor(source, '.suite-palette-item');
    assert.match(row, /text-align:\s*start\s*;/);

    const active = blockFor(source, '.suite-palette-item.active');
    assert.match(active, /box-shadow:\s*inset 3px 0 0 var\(--accent, #6366f1\)\s*;/);

    const mirrored = blockFor(source, '[dir="rtl"] .suite-palette-item.active');
    assert.match(
        mirrored,
        /box-shadow:\s*inset -3px 0 0 var\(--accent, #6366f1\)\s*;/,
        'the selected-row bar must follow the row edge when the palette flips',
    );
});

test('palette help separator spacing is logical', () => {
    const after = blockFor(source, '.suite-palette-help dd::after');
    assert.match(after, /margin-inline-start:\s*var\(--space-2xs\)\s*;/);
    assert.doesNotMatch(after, /(?:^|[;\s])margin-left\s*:/);
});

test('non-vacuity: no physical inline-axis declarations remain', () => {
    assert.doesNotMatch(source, /text-align:\s*left\s*;/);
    assert.doesNotMatch(source, /margin-left:\s*auto\s*;/);
    assert.doesNotMatch(source, /border-(?:left|right):\s*1px/);

    // The centred command palette legitimately keeps its physical centring.
    const palette = blockFor(source, '.suite-command-palette');
    assert.match(palette, /left:\s*50%\s*;/);
    assert.match(palette, /transform:\s*translateX\(-50%\)\s*;/);

    // The rules above are still real: the rail keeps its geometry.
    assert.match(blockFor(source, '.suite-rail'), /width:\s*72px\s*;/);
});
