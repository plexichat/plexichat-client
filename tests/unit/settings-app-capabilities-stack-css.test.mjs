/**
 * Applications "Bot Capabilities" checkbox alignment guard.
 *
 * The group reuses the shared `.checkbox-group` flex row, which packs its
 * four full-sentence labels into a single non-wrapping line inside the
 * settings card. The fix stacks only this group and left-aligns its labels.
 * String/scalar assertions only - no happy-dom DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../../src/settings.html');
const helpers = read('../../src/css/utilities/helpers.css');
const settings = read('../../src/css/features/settings.css');

/** Declaration block for an exact selector, with comments stripped. */
function blockFor(css, selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('applications still renders four full-sentence capability checkboxes', () => {
    const start = html.indexOf('id="app-capabilities"');
    assert.notEqual(start, -1, 'bot capabilities group missing');
    const group = html.slice(start, html.indexOf('</div>', start));
    assert.match(group, /class="checkbox-group" id="app-capabilities"/);
    assert.equal((group.match(/class="checkbox-label"/g) || []).length, 4);
    assert.match(group, /Interaction Components \(buttons, selects\)/);
});

test('the shared checkbox-group stays a horizontal row', () => {
    const base = blockFor(helpers, '.checkbox-group');
    assert.match(base, /display:\s*flex\s*;/);
    assert.doesNotMatch(base, /flex-direction:\s*column\b/);
    assert.doesNotMatch(base, /flex-wrap\s*:/);
});

test('settings stacks the capability list with left-aligned labels', () => {
    const fix = blockFor(settings, '#app-capabilities');
    assert.match(fix, /flex-direction:\s*column\s*;/);
    assert.match(fix, /align-items:\s*flex-start\s*;/);
});

test('the override is scoped to the applications group', () => {
    assert.match(settings, /#app-capabilities\s*\{/);
    const base = blockFor(helpers, '.checkbox-group');
    assert.doesNotMatch(base, /align-items:\s*flex-start\b/);
});
