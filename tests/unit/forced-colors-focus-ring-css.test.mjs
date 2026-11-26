/**
 * Windows High Contrast / `forced-colors: active` focus indicator regression.
 *
 * Many component focus rules (e.g. `.context-menu-item:focus-visible`,
 * `.form-select:focus-visible`) set `outline: none` and rely only on a
 * `box-shadow` ring. forced-colors strips box-shadows, so those controls lose
 * their keyboard focus indication entirely. The global forced-colors rule in
 * base/reset.css is lower specificity than those class rules, so it must use
 * !important to restore a real CanvasText outline.
 *
 * These tests read stylesheets as text and assert CSS contracts - no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const reset = readFileSync(
    new URL('../../src/css/base/reset.css', import.meta.url),
    'utf8',
);
const contextMenu = readFileSync(
    new URL('../../src/css/components/context-menu.css', import.meta.url),
    'utf8',
);
const servers = readFileSync(
    new URL('../../src/css/features/servers.css', import.meta.url),
    'utf8',
);

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(css) {
    const start = css.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block');
    const open = css.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

/** Declaration body for an exact selector prelude (brace-balanced). */
function ruleFor(css, selector) {
    const at = css.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    const open = at + selector.length + 1;
    let depth = 0;
    for (let i = open; i < css.length; i += 1) {
        if (css[i] === '{') depth += 1;
        else if (css[i] === '}') {
            depth -= 1;
            if (depth === 0) return css.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${selector}`);
}

test('component focus rules drop the outline and rely on box-shadow', () => {
    const menu = ruleFor(contextMenu, '.context-menu-item:focus-visible');
    const select = ruleFor(servers, '.form-select:focus-visible');
    const input = ruleFor(servers, '.permissions-toolbar input:focus-visible');

    assert.equal(/outline:\s*none\s*;/.test(menu), true);
    assert.equal(/box-shadow:/.test(menu), true);
    assert.equal(/outline:\s*none\s*;/.test(select), true);
    assert.equal(/box-shadow:/.test(select), true);
    assert.equal(/outline:\s*none\s*;/.test(input), true);
    assert.equal(/box-shadow:/.test(input), true);
});

test('forced-colors restores a real CanvasText outline with !important', () => {
    const block = forcedColorsBlock(reset);

    assert.equal(/:focus-visible\s*\{/.test(block), true);
    assert.equal(
        /outline:\s*2px\s+solid\s+CanvasText\s+!important\s*;/.test(block),
        true,
        'the outline must use a system colour and !important to win over ' +
        'component `outline: none` rules',
    );
    assert.equal(
        /outline-offset:\s*2px\s+!important\s*;/.test(block),
        true,
    );
});
