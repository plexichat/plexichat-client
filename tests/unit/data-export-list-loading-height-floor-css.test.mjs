/**
 * Settings data-export async list host: reserve a height floor while the
 * one-line loading bar paints.
 *
 * settings.html places #data-export-list in the page flow, directly above the
 * Danger Zone settings-card. setupDataExport() calls refreshList(), which first
 * paints a single `.data-export-hint` line containing
 * renderMenuLoading('Loading your exports...') into the host while
 * getDataExports() is in flight. The settled host is a stack of
 * `.data-export-item` cards (header + help + meta), so every fetch pushed the
 * Danger Zone card below down by tens of pixels. A token-backed min-height on
 * the host keeps the page geometry stable across the loading -> content swap.
 *
 * Scalar CSS/JS text assertions only -- no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/features/settings.css', import.meta.url), 'utf8');
const dataExport = readFileSync(new URL('../../src/js/settings/account/data-export.js', import.meta.url), 'utf8');

/** Return the declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in settings.css`);
    return match[2];
}

const FLOOR_SELECTOR = '.data-export-list';

test('async data-export list host declares a token-backed height floor', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.match(
        body,
        /min-height:\s*calc\(var\(--space-2xl\)\s*\*\s*2\)\s*;/,
        'the reserved floor must come from the spacing scale, not a guessed pixel literal',
    );
    assert.doesNotMatch(body, /min-height:\s*\d+px\s*;/, 'no hardcoded pixel height');
});

test('the floor sits on the host and keeps the :empty hide intact', () => {
    const body = ruleBody(css, FLOOR_SELECTOR);
    assert.doesNotMatch(body, /display:\s*none/, 'the host must still render while its loading hint paints');
    // :empty must keep hiding the reserved floor before any data/placeholder
    // is painted, otherwise an empty list would leave a 96px gap.
    assert.match(css, /\.data-export-list:empty\s*\{[^}]*display:\s*none\s*;/);
});

test('the cause is real: the placeholder is a one-line loading bar', () => {
    assert.match(dataExport, /renderMenuLoading\(\s*'Loading your exports\.\.\.'\s*\)/);
    assert.match(dataExport, /await refreshList\(\)/);
});
