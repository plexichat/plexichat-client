/**
 * Narrow-viewport guard for the voice participant context menu.
 *
 * `.voice-context-menu` is a fixed popover with `min-width: 180px` and no
 * width cap. voice/ui.js used to place it exactly at the pointer:
 *   menu.style.left = e.clientX + 'px';
 *   menu.style.top = e.clientY + 'px';
 * with no viewport clamp at all. Right-clicking a participant near the right
 * or bottom edge of a narrow viewport therefore drew menu rows off-screen and
 * unreachable (WCAG 1.4.10 reflow).
 *
 * The fix measures the mounted menu and clamps both axes inside the viewport
 * with an 8px gutter, and caps the box with `max-width: calc(100vw - 16px)`.
 *
 * Scalar source-text assertions only: CSS and JS are read as text and checked
 * for the declarations. No DOM is constructed and nothing is deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/layout/user-panel.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const js = fs.readFileSync(
    new URL('../../src/js/voice/ui.js', import.meta.url),
    'utf8',
);

/** Declaration block for an exact selector. */
function blockFor(selector) {
    const marker = `${selector} {`;
    const start = css.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = css.indexOf('{', start);
    const close = css.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
    return css.slice(open + 1, close);
}

test('voice participant context menu is capped to the viewport minus both gutters', () => {
    assert.match(
        blockFor('.voice-context-menu'),
        /max-width:\s*calc\(100vw\s*-\s*16px\)/,
        'expected a viewport-relative max-width on .voice-context-menu',
    );
});

test('the cap keeps the 180px preferred minimum width', () => {
    const block = blockFor('.voice-context-menu');
    // The 180px floor is capped with min() so the bare floor cannot win
    // over max-width on sub-196px viewports (min-width beats max-width).
    assert.match(block, /min-width:\s*min\(180px,\s*calc\(100vw\s*-\s*16px\)\)\s*;/);
    assert.doesNotMatch(block, /max-width:\s*180px\s*;/);
    assert.doesNotMatch(block, /max-width:\s*100%\s*;/);
});

test('the menu is no longer positioned at the raw cursor coordinates', () => {
    assert.doesNotMatch(js, /menu\.style\.left\s*=\s*e\.clientX/);
    assert.doesNotMatch(js, /menu\.style\.top\s*=\s*e\.clientY/);
});

test('the menu measures itself and clamps both axes inside the viewport', () => {
    assert.match(js, /const menuWidth\s*=\s*menu\.offsetWidth/);
    assert.match(js, /const menuHeight\s*=\s*menu\.offsetHeight/);
    assert.match(js, /window\.innerWidth\s*-\s*menuWidth\s*-\s*margin/);
    assert.match(js, /window\.innerHeight\s*-\s*menuHeight\s*-\s*margin/);
    assert.match(js, /menu\.style\.left\s*=\s*`\$\{left\}px`/);
    assert.match(js, /menu\.style\.top\s*=\s*`\$\{top\}px`/);
});

test('the clamp runs after the menu is mounted so measurements are real', () => {
    const mount = js.indexOf('document.body.appendChild(menu);');
    const measure = js.indexOf('const menuWidth = menu.offsetWidth');
    assert.notEqual(mount, -1, 'menu must be mounted');
    assert.notEqual(measure, -1, 'menu must be measured');
    assert.ok(measure > mount, 'measurement must follow mounting');
});
