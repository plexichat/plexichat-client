/**
 * WCAG 1.4.10 reflow guard for the PlexiBoard template picker at 200% zoom.
 *
 * toggleTemplates() (js/whiteboard/templates.js) mounts a fixed
 * `.whiteboard-templates` panel holding all 17 template buttons in one
 * column -- ~660px tall. resolveTemplatePanelPosition() clamps the panel's
 * top/left into the viewport, but the panel itself had no max-height and no
 * scroll (the sibling context menu caps both axes and scrolls). At 200%
 * browser zoom the CSS viewport is ~640x360, so the clamped panel starts at
 * the 8px margin and every button below the fold is painted off-screen with
 * no way to reach it.
 *
 * The fix mirrors the shared context menu's viewport cap: the panel is
 * bounded to the viewport minus the 8px gutters on both axes and scrolls
 * vertically. The cap is applied before toggleTemplates() measures
 * offsetHeight, so the position helper places a panel that actually fits.
 * The 208px desktop column, its ink and the button metrics are unchanged.
 *
 * Static CSS/markup text assertions and scalar geometry only -- no DOM
 * construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { resolveTemplatePanelPosition } from '../../src/js/whiteboard/templates.js';

const read = (rel) => fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)),
    'utf8',
);
const plain = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');

const CSS = plain(read('src/css/features/whiteboard.css'));
const JS = read('src/js/whiteboard/templates.js');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(source, selector) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

const panel = () => blockFor(CSS, '.whiteboard-templates');
const templateButton = () => blockFor(CSS, '.whiteboard-template-btn');

// The census viewport for 200% zoom: 1280x720 display -> 640x360 CSS px
// (the same viewport the sibling reflow guards use). The position helper
// keeps an 8px margin on every edge.
const VIEWPORT = { width: 640, height: 360 };
const GUTTER = 8;
const GUTTERS = GUTTER * 2;

test('the live picker mounts 17 template choices in the fixed panel (non-vacuity)', () => {
    assert.match(JS, /panel\.className = "whiteboard-templates";/, 'panel is mounted');
    assert.match(JS, /TEMPLATES\.forEach\(function \(tpl, index\)/, 'every template becomes a button');
    assert.match(JS, /btn\.className = "whiteboard-template-btn";/, 'buttons share the row class');
    assert.match(JS, /panel\.appendChild\(btn\);/, 'buttons are appended to the panel');

    const start = JS.indexOf('const TEMPLATES = [');
    assert.notEqual(start, -1, 'missing the template list');
    const list = JS.slice(start, JS.indexOf('];', start));
    const count = (list.match(/\{ id: "/g) || []).length;
    assert.equal(count, 17, `expected 17 templates, saw ${count}`);
});

test('the panel keeps its 208px fixed column geometry', () => {
    const block = panel();
    assert.match(block, /position:\s*fixed\s*;/, 'still a floating menu');
    assert.match(block, /width:\s*208px\s*;/, 'desktop column width unchanged');
    assert.match(block, /flex-direction:\s*column\s*;/, 'choices stay stacked');
    assert.match(block, /gap:\s*4px\s*;/, 'row gap unchanged');
    assert.match(block, /padding:\s*8px\s*;/, 'panel padding unchanged');
});

test('at 200% zoom the 17-button column is taller than the viewport', () => {
    // Conservative floor: each button is 8px + 8px padding around one 13px
    // line; 16 gaps of 4px and the panel's own 16px padding add on top.
    const rows = 17;
    const rowFloor = 8 + 8 + 13;
    const naturalFloor = rows * rowFloor + (rows - 1) * 4 + 2 * 8;
    const available = VIEWPORT.height - GUTTERS;
    assert.ok(available > 0, 'the capped viewport is positive');
    assert.ok(
        naturalFloor > available,
        `${naturalFloor}px of button column must exceed the ${available}px viewport`,
    );
});

test('the panel caps to the viewport on both axes and scrolls its menu', () => {
    const block = panel();
    assert.match(block, /max-width:\s*calc\(100vw - 16px\)\s*;/, 'width is capped to the viewport');
    assert.match(block, /max-height:\s*calc\(100vh - 16px\)\s*;/, 'height fallback is capped');
    assert.match(block, /max-height:\s*calc\(100dvh - 16px\)\s*;/, 'dynamic viewport height is capped');
    assert.match(block, /overflow-y:\s*auto\s*;/, 'the overflow becomes a scrollport');
});

test('the capped panel fits where the position helper places it', () => {
    const cappedHeight = VIEWPORT.height - GUTTERS; // max-height binds at 200%
    const pos = resolveTemplatePanelPosition(
        { left: 40, top: 100, right: 240, bottom: 124 },
        { width: 208, height: cappedHeight },
        VIEWPORT,
    );
    assert.equal(pos.top >= GUTTER, true, 'top stays inside the top gutter');
    assert.equal(pos.top + cappedHeight <= VIEWPORT.height - GUTTER, true,
        'every template row stays inside the viewport');
    assert.equal(pos.left + 208 <= VIEWPORT.width - GUTTER, true,
        'the column stays inside horizontally');
});

test('without the cap the same panel is still painted below the fold', () => {
    const naturalHeight = 660; // the picker's measured unbounded height
    const pos = resolveTemplatePanelPosition(
        { left: 40, top: 300, right: 240, bottom: 324 },
        { width: 208, height: naturalHeight },
        VIEWPORT,
    );
    assert.equal(pos.top, GUTTER, 'the clamp collapses to the top gutter');
    assert.equal(
        pos.top + naturalHeight > VIEWPORT.height - GUTTER,
        true,
        'and the button tail is left off-screen -- the regression this cap fixes',
    );
});

test('the fix is geometry-only: ink and button metrics are untouched', () => {
    const block = panel();
    assert.doesNotMatch(block, /#[0-9a-f]{3,8}\b/i, 'no literal colour introduced');
    assert.match(block, /background:\s*var\(--bg-secondary\)\s*;/, 'panel fill unchanged');
    assert.match(block, /box-shadow:\s*0 12px 40px rgb\(0 0 0 \/ 0\.5\)\s*;/, 'shadow unchanged');

    const button = templateButton();
    assert.match(button, /padding:\s*8px 10px\s*;/, 'button padding unchanged');
    assert.match(button, /font-size:\s*0\.8125rem\s*;/, 'button type unchanged');
    assert.doesNotMatch(button, /max-height\s*:/, 'buttons keep their natural height');
});
