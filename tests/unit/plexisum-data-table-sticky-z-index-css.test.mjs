/**
 * The PlexiSum data-table header is sticky chrome: it must keep painting above
 * the cells that scroll beneath it. As committed it had `position: sticky`
 * with no z-index (auto), so later positioned workspace content could win the
 * stacking order wherever the surfaces meet. Lift it with the shared
 * --z-sticky step already used by the launcher header, mobile content-header,
 * theme topbar and PlexiStash sidebar, preserving every visual property.
 *
 * Plain-text CSS assertions only -- no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const variables = readFileSync(
    new URL('../../src/css/base/variables.css', import.meta.url), 'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

function zToken(name) {
    const match = variables.match(new RegExp(`--${name}:\\s*(\\d+)\\s*;`));
    assert.ok(match, `missing --${name} in the shared z-index scale`);
    return Number(match[1]);
}

test('the data-table header sticks to the top of its scroll container', () => {
    const block = blockFor('.plexisum-data-table thead th');
    assert.match(block, /position:\s*sticky\s*;/);
    assert.match(block, /top:\s*0\s*;/);
});

test('the sticky header uses the shared token, not an auto or magic z-index', () => {
    const block = blockFor('.plexisum-data-table thead th');
    assert.match(block, /z-index:\s*var\(--z-sticky\)\s*;/);
    assert.doesNotMatch(block, /z-index:\s*\d+\s*;/);
    assert.ok(zToken('z-sticky') > 0, '--z-sticky must lift the header above scrolling cells');
});

test('the sticky step clears dropdowns but stays below overlays and modals', () => {
    assert.ok(zToken('z-sticky') > zToken('z-dropdown'), '--z-sticky must clear --z-dropdown');
    assert.ok(zToken('z-sticky') < zToken('z-nav'), '--z-sticky must stay below --z-nav');
    assert.ok(zToken('z-sticky') < zToken('z-modal'), '--z-sticky must stay below --z-modal');
});
