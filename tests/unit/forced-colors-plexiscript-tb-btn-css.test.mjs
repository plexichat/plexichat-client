/**
 * Windows High Contrast / `forced-colors: active` pressed PlexiScript
 * toolbar-button regression.
 *
 * `.plexiscript-tb-btn.active` is the pressed state of the Line Numbers /
 * Word Wrap / Minimap / Split-editor toggles (toolbar.js and minimap.js
 * toggle `.active`, toggle-aria.js syncs `aria-pressed`): an author indigo
 * wash, `--accent` ink and an inset `box-shadow` bottom bar. The idle
 * button sets `border: none`, so forced-colors collapses the wash to
 * Canvas, the ink to CanvasText and strips the box-shadow bar - the on
 * toggle becomes visually identical to its idle siblings. This is the
 * PlexiScript editor sibling of the whiteboard tool-button fix
 * (4d224dcc) and of the PlexiSum format-button fix (9cc61b77). Audit:
 * the PlexiScribe ribbon/find-option toggles, the PlexiSum format toggles,
 * the whiteboard tool buttons and the artifacts toggle already redraw in
 * forced-colors, and the PlexiBoard/artifact-type chosen states pin a
 * check glyph that survives; the PlexiScript toolbar toggles did not.
 *
 * plexiscript.css now redraws the pressed button with Highlight /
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
    new URL('../../src/css/features/plexiscript.css', import.meta.url),
    'utf8',
);
const toolbarJs = readFileSync(
    new URL('../../src/js/plexiscript/toolbar.js', import.meta.url),
    'utf8',
);
const toggleAriaJs = readFileSync(
    new URL('../../src/js/plexiscript/toggle-aria.js', import.meta.url),
    'utf8',
);
const minimapJs = readFileSync(
    new URL('../../src/js/plexiscript/minimap.js', import.meta.url),
    'utf8',
);

const baseSelector = '.plexiscript-tb-btn';
const activeSelector = '.plexiscript-tb-btn.active';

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

test('.active is the live pressed marker on the PlexiScript toolbar toggles', () => {
    assert.equal(toolbarJs.includes('this.classList.toggle("active", state.showLineNumbers);'), true,
        'toolbar.js toggles .active from the line-numbers state');
    assert.equal(toolbarJs.includes('minimapBtn.classList.toggle("active", state.showMinimap);'), true,
        'toolbar.js toggles .active from the minimap state');
    assert.equal(minimapJs.includes('btn.classList.toggle("active", state.showMinimap);'), true,
        'minimap.js toggles .active from the minimap state');
    assert.equal(toggleAriaJs.includes("button.setAttribute('aria-pressed', pressed);"), true,
        'toggle-aria.js writes aria-pressed for the toolbar toggles');
    for (const label of ['Line Numbers', 'Word Wrap', 'Minimap', 'Split editor']) {
        assert.equal(
            toolbarJs.includes(`aria-label="${label}" aria-pressed="false"`),
            true,
            `${label} still declares aria-pressed`,
        );
    }
});

test('normal-theme buttons reserve no border and mark pressed with author colours only', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(/border:\s*none\s*;/.test(base), true,
        'the idle button carries no border edge');
    assert.equal(/width:\s*30px\s*;/.test(base) && /height:\s*30px\s*;/.test(base), true,
        'the button is the fixed 30px box the forced-colors border must fit');
    assert.equal(active.includes('background: rgb(99, 102, 241, 0.2);'), true,
        'the pressed wash is an author tint that collapses to Canvas');
    assert.equal(active.includes('color: var(--accent);'), true,
        'the pressed ink is the author accent token');
    assert.equal(/box-shadow:\s*inset 0 -2px 0 var\(--accent\)\s*;/.test(active), true,
        'the pressed bar is an inset box-shadow, which forced-colors strips');
    assert.equal(/(^|[{;])\s*border\s*:/.test(active), false,
        'the pressed button declares no border of its own');
});

test('forced-colors redraws the pressed button with system colours at the same 30px geometry', () => {
    const block = forcedColorsBlockFor(css, activeSelector);

    assert.equal(block.includes(activeSelector), true,
        'the forced block covers the pressed toolbar button');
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
    assert.equal(active.includes('background: rgb(99, 102, 241, 0.2);'), true,
        'the base rule still uses its original author wash');
    assert.equal(active.includes('border: 2px'), false,
        'the base rule gained no real border outside forced-colors');
});
