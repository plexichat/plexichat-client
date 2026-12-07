/**
 * Guards the full-page suite workspace export-menu rule.
 *
 * renderExportDropdown() (src/js/suite/shared/workspace-header.js) emits
 * `.plexisuite-export-dropdown` > `.plexisuite-export-menu.hidden` with
 * `.plexisuite-export-item` buttons (role="menuitem") in every full-page suite
 * workspace header. No committed CSS rule matched any of those classes, so the
 * items were bare native buttons and the menu widened the header row inline.
 * suite-workspace-fixes.css now gives them token-backed chrome and geometry.
 *
 * Text/scalar/attribute assertions only: no DOM construction, no parsed-style
 * deep-diff, no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/suite-workspace-fixes.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

const js = readFileSync(
    new URL('../../src/js/suite/shared/workspace-header.js', import.meta.url),
    'utf8',
);

/** Declaration body of an exact selector (brace-balanced). */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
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

test('the shared workspace header emits the export-menu markup and role', () => {
    assert.equal(js.includes("el('div', 'plexisuite-export-dropdown')"), true);
    assert.equal(js.includes("el('div', 'plexisuite-export-menu hidden')"), true);
    assert.equal(js.includes("el('button', 'plexisuite-export-item', format.label)"), true);
    assert.equal(js.includes("setAttribute('role', 'menu')"), true);
    assert.equal(js.includes("item.setAttribute('role', 'menuitem')"), true);
});

test('suite-workspace-fixes.css has rules for every emitted export-menu class', () => {
    for (const selector of [
        '.plexisuite-export-dropdown',
        '.plexisuite-export-menu',
        '.plexisuite-export-menu:not(.hidden)',
        '.plexisuite-export-item',
    ]) {
        assert.ok(blockFor(selector).length > 0, `empty rule: ${selector}`);
    }
});

test('the menu overlays the trigger using existing tokens', () => {
    const wrapper = blockFor('.plexisuite-export-dropdown');
    assert.match(wrapper, /position:\s*relative\s*;/);
    const menu = blockFor('.plexisuite-export-menu');
    assert.match(menu, /position:\s*absolute\s*;/);
    assert.match(menu, /z-index:\s*var\(--z-dropdown\s*\)\s*;/);
    assert.match(menu, /background:\s*var\(--bg-secondary\s*\)\s*;/);
    assert.match(menu, /border:\s*1px solid var\(--border\s*\)\s*;/);
    assert.match(menu, /box-shadow:\s*var\(--shadow-menu\s*\)\s*;/);
});

test('the visible menu stacks its items and keeps .hidden authoritative', () => {
    const shown = blockFor('.plexisuite-export-menu:not(.hidden)');
    assert.match(shown, /display:\s*flex\s*;/);
    assert.match(shown, /flex-direction:\s*column\s*;/);
    assert.equal(css.includes('.plexisuite-export-menu.hidden'), false,
        'a plain .hidden override must not leak into the visible-menu rule');
});

test('export items use theme surface/ink plus a token-backed hover cue', () => {
    const item = blockFor('.plexisuite-export-item');
    assert.match(item, /background:\s*var\(--bg-tertiary\s*\)\s*;/);
    assert.match(item, /color:\s*var\(--text-primary\s*\)\s*;/);
    assert.match(item, /padding:\s*var\(--space-2xs\)\s+var\(--space-sm\)\s*;/);
    assert.match(item, /border-radius:\s*var\(--radius-sm\s*\)\s*;/);
    const hover = blockFor('.plexisuite-export-item:is(:hover, :focus-visible)');
    assert.match(hover, /color:\s*var\(--accent-ink\s*\)\s*;/);
});
