/**
 * Windows High Contrast / `forced-colors: active` pressed whiteboard
 * tool-button regression.
 *
 * `.whiteboard-tool-btn.active` is the pressed state of the Pen / Select /
 * Connector / Frame tool toggles (tools.js toggles `.active` and syncs
 * `aria-pressed` via tool-aria.js, and minimap-notes.js toggles it on the
 * minimap toggle): an author `--accent-soft` wash, `--text-primary` ink
 * and an inset `box-shadow` edge. The idle button sets `border: none`, so
 * forced-colors collapses the wash to Canvas, the ink to CanvasText and
 * strips the box-shadow edge - the selected tool becomes visually
 * identical to its idle siblings. This is the whiteboard editor sibling
 * of the PlexiSum format-button fix (9cc61b77) and of the suite-rail-item
 * fix, whose border-none base also redraws with a 2px CanvasText edge.
 *
 * whiteboard.css now redraws the pressed button with Highlight /
 * HighlightText plus a real 2px CanvasText border (the button is a fixed
 * 30px border-box, so the outer geometry is unchanged). The normal theme
 * is untouched.
 *
 * Tests inspect the stylesheet (and the toggle wiring) as text only
 * (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);
const toolsJs = readFileSync(
    new URL('../../src/js/whiteboard/tools.js', import.meta.url),
    'utf8',
);
const toolAriaJs = readFileSync(
    new URL('../../src/js/whiteboard/tool-aria.js', import.meta.url),
    'utf8',
);

const baseSelector = '.whiteboard-tool-btn';
const activeSelector = '.whiteboard-tool-btn.active';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, sel) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `${sel} not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error(`unbalanced block for ${sel}`);
}

/** Body of the forced-colors media block whose prelude text covers `sel`. */
function forcedColorsBlockFor(source, sel) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    while (true) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1,
            `expected a forced-colors media block covering ${sel}`);
        const open = source.indexOf('{', start);
        let depth = 0;
        let close = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { close = i; break; }
            }
        }
        assert.notEqual(close, -1, 'unbalanced forced-colors media block');
        const body = source.slice(open + 1, close);
        if (body.includes(sel)) return body;
        from = close + 1;
    }
}

test('.active is the live pressed marker on the whiteboard tool toggles', () => {
    assert.equal(toolsJs.includes('btn.classList.toggle("active", state.tool === tool.id);'), true,
        'tools.js toggles .active from the selected tool');
    assert.equal(toolsJs.includes('setToolPressed(btn, state.tool === tool.id);'), true,
        'tools.js syncs aria-pressed with the visual state');
    assert.equal(toolAriaJs.includes("button.setAttribute('aria-pressed', pressed);"), true,
        'tool-aria.js writes aria-pressed for the tool toggles');
});

test('normal-theme buttons reserve no border and mark pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(/border:\s*none\s*;/.test(base), true,
        'the idle button carries no border edge');
    assert.equal(active.includes('background: var(--accent-soft, var(--bg-hover));'), true,
        'the pressed wash is an author token that collapses to Canvas');
    assert.equal(active.includes('color: var(--text-primary);'), true,
        'the pressed ink is the author text token');
    assert.equal(/box-shadow:\s*inset 0 0 0 1px var\(--accent-ink, var\(--border-strong\)\)\s*;/.test(active), true,
        'the pressed edge is an inset box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed button declares no border of its own');
});

test('forced-colors redraws the pressed button with system colours at the same 30px geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed tool button');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the pressed button a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'button ink must stay legible on the Highlight fill');
    assert.equal(/border:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a 2px CanvasText border matches the edge other border-none pressed controls draw');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('background: var(--accent-soft, var(--bg-hover));'), true,
        'the base rule still uses its original author wash token');
    assert.equal(active.includes('border: 2px'), false,
        'the base rule gained no real border outside forced-colors');
});
