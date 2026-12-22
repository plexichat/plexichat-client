/**
 * Suite settings dropdown stacking guard.
 *
 * `.suite-settings-menu` is an absolutely positioned popup in the ribbon. It
 * shares the root stacking context with the workspace panels it can be opened
 * over: `.plexistash-panel` sits at --z-overlay (500) and `.plexisum-panel` at
 * --z-modal (1000). At --z-dropdown (100) those panels paint over the menu and
 * swallow clicks on its items. The popup now uses the menu tier
 * (--z-context-menu, 1100): above both panel levels, below tooltips/toasts.
 *
 * Reads the stylesheets as plain text from the working tree. Scalar/attribute
 * assertions only -- no DOM, no happy-dom deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const shell = strip(read('../../src/css/layout/suite-shell.css'));
const vars = strip(read('../../src/css/base/variables.css'));
const stash = strip(read('../../src/css/suite/plexistash.css'));
const sum = strip(read('../../src/css/suite/plexisum.css'));

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block: ${selector}`);
}

function zToken(name) {
    const match = new RegExp(`--${name}:\\s*(\\d+)\\s*;`).exec(vars);
    assert.ok(match, `missing --${name} in the shared z-index scale`);
    return Number(match[1]);
}

test('the settings dropdown keeps its anchored, viewport-capped geometry', () => {
    const menu = blockFor(shell, '.suite-settings-menu');
    assert.match(menu, /position:\s*absolute\s*;/);
    assert.match(menu, /top:\s*calc\(100%\s*\+\s*6px\)\s*;/);
    assert.match(menu, /inset-inline-end:\s*0\s*;/);
    assert.match(menu, /max-width:\s*calc\(100vw\s*-\s*16px\)/);
});

test('suite panels the menu must cover sit above the dropdown tier', () => {
    assert.match(blockFor(stash, '.plexistash-panel'), /z-index:\s*var\(--z-overlay\b/);
    assert.match(blockFor(sum, '.plexisum-panel'), /z-index:\s*var\(--z-modal\b/);
    assert.ok(zToken('z-overlay') > zToken('z-dropdown'), 'app panels already clear --z-dropdown');
    assert.ok(zToken('z-modal') > zToken('z-overlay'), 'the Sum panel is the highest panel tier');
});

test('the menu clears both panel tiers via the menu popup tier', () => {
    const menu = blockFor(shell, '.suite-settings-menu');
    assert.match(menu, /z-index:\s*var\(--z-context-menu\)\s*;/);
    assert.doesNotMatch(menu, /z-index:\s*var\(--z-dropdown/, '--z-dropdown is behind the panels');
    assert.doesNotMatch(menu, /z-index:\s*var\(--z-modal/, '--z-modal ties the Sum panel');
    assert.ok(zToken('z-context-menu') > zToken('z-modal'), 'menu must clear the highest panel tier');
    assert.ok(zToken('z-context-menu') < zToken('z-tooltip'), 'tooltips must still win over menus');
    assert.ok(zToken('z-context-menu') < zToken('z-toast'), 'toasts must still win over menus');
});

test('the menu keeps its token-backed elevated surface', () => {
    const menu = blockFor(shell, '.suite-settings-menu');
    assert.match(menu, /background:\s*var\(--bg-elevated\)\s*;/);
    assert.match(menu, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(menu, /box-shadow:\s*var\(--shadow-menu\)\s*;/);
});
