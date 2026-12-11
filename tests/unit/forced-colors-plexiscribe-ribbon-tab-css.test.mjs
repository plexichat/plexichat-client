/**
 * Windows High Contrast / `forced-colors: active` active PlexiScribe
 * ribbon tab regression.
 *
 * Every ribbon tab carries a real 2px bottom border: transparent when
 * idle (`border-bottom: 2px solid transparent`) and accent-coloured when
 * active, at font-weight 700. Only background-color keeps its alpha
 * channel under forced-colors; border colours have no transparent-alpha
 * exemption, so the idle transparent edge is forced to an opaque
 * CanvasText underline on every tab and the active edge collapses to the
 * same colour, leaving only the weight bump to mark the open panel.
 * plexiscribe.css now hides the idle edge with the Canvas system colour
 * and redraws the active tab with Highlight / HighlightText plus a real
 * 2px CanvasText bottom border inside a forced-colors block, leaving
 * the normal theme alone. This is the PlexiScribe sibling of the local
 * plexisum sheet-tab and Univer sheet-tab fixes, which were audited
 * alongside the plexistash tab, plexiscript file tab and suite rail
 * item (all already redraw in forced-colors).
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/plexiscribe.css', import.meta.url),
    'utf8',
);

const baseSelector = '.plexiscribe-ribbon-tab';
const activeSelector = '.plexiscribe-ribbon-tab.active';

/** Declaration body for the first exact selector prelude (brace-balanced, grouped-safe). */
function ruleFor(source, sel) {
    const marker = `${sel} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        assert.notEqual(at, -1, `${sel} not found`);
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        const open = source.indexOf('{', at);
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
    throw new Error(`${sel} not found`);
}

/** Body of the forced-colors media block that covers `sel`. */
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

test('normal-theme tabs carry a transparent idle edge and an accent-only active edge', () => {
    const base = ruleFor(css, baseSelector);
    const active = ruleFor(css, activeSelector);

    assert.equal(base.includes('border-bottom: 2px solid transparent;'), true,
        'the idle tab reserves its edge with a transparent bottom border');
    assert.equal(active.includes('color: var(--accent);'), true,
        'the active tab relies on an author accent ink token');
    assert.equal(active.includes('border-bottom-color: var(--accent);'), true,
        'the only edge change is a bottom-border colour repaint');
    assert.equal(/background\s*:/.test(active), false,
        'the active tab declares no fill of its own');
    assert.equal(/(^|[^;{])border-bottom:\s/.test(active), false,
        'the active tab declares no border-bottom width of its own');
});

test('forced-colors hides the idle edge and redraws the active tab with system colours', () => {
    const block = forcedColorsBlockFor(css, activeSelector);
    const idle = ruleFor(block, baseSelector);
    const active = ruleFor(block, activeSelector);

    assert.equal(/border-bottom-color:\s*Canvas\s*;/.test(idle), true,
        'the idle transparent edge must be repainted Canvas so it is not forced opaque');
    assert.equal(/background:\s*Highlight\s*;/.test(active), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(active), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-bottom:\s*2px\s+solid\s+CanvasText\s*;/.test(active), true,
        'a real 2px CanvasText bottom border gives the selection a surviving edge');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rules', () => {
    const baseIndex = css.indexOf(`${activeSelector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active-tab rule');

    const active = ruleFor(css, activeSelector);
    assert.equal(active.includes('border-bottom-color: var(--accent);'), true,
        'the base active rule still uses its original author edge colour');
    assert.equal(active.includes('font-weight: 700;'), true,
        'the base active rule still carries its weight cue');
    assert.equal(/Highlight/.test(active), false,
        'no system colour leaked into the normal-theme active rule');
});
