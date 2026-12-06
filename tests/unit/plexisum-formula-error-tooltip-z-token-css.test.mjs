/**
 * The PlexiSum formula-error tooltip is floating chrome: its stacking step
 * must come from the shared z-index scale. It shipped with a hard-coded
 * `z-index: 1200`, duplicating `--z-tooltip: 1200` in variables.css. Using the
 * token preserves the exact value, so the tooltip still paints above the
 * import wizard / conflict resolver overlay (--z-context-menu, 1100) and
 * below --z-toast (1300).
 *
 * Plain-text CSS assertions only — no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url), 'utf8',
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

test('the formula-error tooltip is fixed-position chrome', () => {
    const block = blockFor('.plexisum-formula-error-tooltip');
    assert.match(block, /position:\s*fixed\s*;/);
});

test('the tooltip uses the shared z-token, not a magic number', () => {
    const block = blockFor('.plexisum-formula-error-tooltip');
    assert.match(block, /z-index:\s*var\(--z-tooltip\)\s*;/);
    assert.doesNotMatch(block, /z-index:\s*\d+\s*;/);
});

test('the token preserves the previous stacking position', () => {
    assert.equal(zToken('z-tooltip'), 1200, '--z-tooltip must equal the replaced literal');
    assert.ok(zToken('z-tooltip') > zToken('z-context-menu'), '--z-tooltip must clear the wizard overlay');
    assert.ok(zToken('z-tooltip') < zToken('z-toast'), '--z-tooltip must stay below --z-toast');
});
