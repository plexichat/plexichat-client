/**
 * WCAG 1.4.10 reflow guard for the create/edit role dialog.
 *
 * `#role-modal .modal-content` is 90% wide with 24px (`--space-lg`) padding.
 * Its permissions section uses a fixed two-column `.permissions-list`
 * (`1fr 1fr`, gap `--space-sm`) beside a single-row `.permissions-toolbar`.
 * At the 320px CSS width produced by 400% zoom the content box is ~240px, so
 * each grid track is ~116px while labels such as "Administrator (Full Access)"
 * are wider than that. The auto-sized grid children push the list past the
 * modal's `contain: layout paint` edge and clip it. No responsive rule existed
 * for this dialog (it is not under `body.settings-page.mobile-layout`).
 *
 * The fix stacks the permission checkboxes into one column and lets the filter
 * toolbar wrap below the mobile breakpoint. Every rule is media-query scoped,
 * so the desktop two-column grid and single-row toolbar are unchanged.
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
const servers = load('features/servers.css');
const modals = load('components/modals.css');
const variables = load('base/variables.css');

/** Declaration block for an exact selector in a stylesheet. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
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

/** Resolve one level of `var(--token)` indirection in the spacing scale. */
function tokenPx(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*([^;]+);`));
    assert.ok(match, `missing token --${name}`);
    let value = match[1].trim();
    if (value.startsWith('var(')) {
        const inner = value.match(/var\(\s*(--[\w-]+)\s*\)/)[1].slice(2);
        value = tokenPx(inner);
    }
    const px = Number.parseFloat(value);
    assert.ok(Number.isFinite(px), `token --${name} is not a length: ${value}`);
    return px;
}

const narrow = atRule(responsive, '@media (width <= 768px)');

test('desktop role dialog keeps its fixed two-column grid and padded modal', () => {
    assert.match(blockFor(servers, '.permissions-list'), /grid-template-columns:\s*1fr 1fr\b/);
    assert.doesNotMatch(blockFor(servers, '.permissions-list'), /grid-template-columns:\s*1fr\s*;/);
    assert.doesNotMatch(blockFor(servers, '.permissions-toolbar'), /flex-wrap/);
    const modal = blockFor(modals, '.modal-content');
    assert.match(modal, /width:\s*90%/);
    assert.match(modal, /contain:\s*layout paint/);
    assert.equal(tokenPx('space-lg'), 24);
    assert.equal(tokenPx('space-sm'), 8);
});

test('the 320px two-column track is too narrow for the longest label', () => {
    const content = 320 * 0.9 - 2 * tokenPx('space-lg'); // 288 - 48 = 240px
    const twoColumnTrack = (content - tokenPx('space-sm')) / 2; // (240 - 8) / 2 = 116px
    assert.equal(content, 240);
    assert.equal(twoColumnTrack, 116);
    // "Administrator (Full Access)" + checkbox + gap cannot fit 116px, so the
    // auto-sized grid child overflows the dialog's paint-containment edge.
    assert.ok(twoColumnTrack < 120);
});

test('narrow rule stacks the checkboxes into one column', () => {
    const list = blockFor(narrow.body, '.permissions-list');
    assert.match(list, /grid-template-columns:\s*1fr\s*;/);
    assert.doesNotMatch(list, /1fr 1fr/);
});

test('narrow rule lets the filter toolbar wrap', () => {
    assert.match(blockFor(narrow.body, '.permissions-toolbar'), /flex-wrap:\s*wrap/);
    assert.match(blockFor(narrow.body, '.permissions-toolbar input'), /min-width:\s*0/);
});

test('the stacking rule is media-scoped, so the desktop grid is untouched', () => {
    const outside = responsive.replace(narrow.text, '');
    assert.doesNotMatch(outside, /\.permissions-list\s*\{/);
    assert.doesNotMatch(outside, /\.permissions-toolbar\s*\{/);
});
