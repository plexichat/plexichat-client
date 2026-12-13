/**
 * Windows High Contrast / `forced-colors: active` active Univer sheet tab
 * regression.
 *
 * Univer marks the selected sheet tab (`.univer-sheet-bar-tab.active`
 * inside `.plexisum-univer-host`) with an author fill and ink, a shadow,
 * and a bold weight; the host override in plexisum-univer.css only
 * repaints the ink to `--accent-ink` and the `border-bottom-color` to
 * `--primary` on an element that carries no bottom border width.
 * forced-colors collapses author backgrounds to the system Canvas colour,
 * forces ink to CanvasText and strips box-shadows, so the selected tab
 * then looks identical to its siblings apart from the weight bump and
 * the open sheet disappears. plexisum-univer.css now redraws it with the
 * Highlight / HighlightText system colours plus a real 2px CanvasText
 * bottom border inside a forced-colors block (with !important, to
 * outrank Univer's own !important dark-mode utilities on the element),
 * leaving the normal theme alone. This is the Univer sibling of the
 * local plexisum sheet-tab fix.
 *
 * Audited alongside: the local plexisum sheet tab, the plexistash tab and
 * the plexiscript file tab already carry forced-colors redraws; the
 * plexiscribe ribbon tab already shows its 2px bottom border only when
 * active (the invite-tab pattern), so it survives without a redraw here.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum-univer.css', import.meta.url),
    'utf8',
);

const selector = '.plexisum-univer-host .univer-sheet-bar-tab.active';

/** Declaration body for the first exact selector prelude (brace-balanced). */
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

test('normal-theme active tab is author-colour only with no bottom border width', () => {
    const active = ruleFor(css, selector);

    assert.equal(/color:\s*var\(--accent-ink\)\s*;/.test(active), true,
        'the host override relies on an author ink token');
    assert.equal(/border-bottom-color:\s*var\(--primary,\s*#6c5ce7\)\s*!important\s*;/.test(active), true,
        'the only edge change is a bottom-border colour repaint');
    assert.equal(/background\s*:/.test(active), false,
        'the host override declares no fill of its own');
    assert.equal(/(^|[^-;{])border-bottom\s*:/.test(active), false,
        'the active tab declares no border-bottom width outside forced-colors');
    assert.equal(/box-shadow\s*:/.test(active), false,
        'the active tab has no box-shadow cue to survive forced-colors');
});

test('forced-colors redraws the active tab with system colours and a real edge', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*!important\s*;/.test(block), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*!important\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-bottom:\s*2px\s+solid\s+CanvasText\s*!important\s*;/.test(block), true,
        'a real 2px CanvasText bottom border gives the selection a surviving edge');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const baseIndex = css.indexOf(`${selector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active-tab rule');

    const active = ruleFor(css, selector);
    assert.equal(/color:\s*var\(--accent-ink\)\s*;/.test(active), true,
        'the base rule still uses its original author ink token');
    assert.equal(/border-bottom:\s*2px/.test(active), false,
        'the base rule gained no bottom border outside forced-colors');
    assert.equal((active.match(/!important/g) || []).length, 1,
        'the base rule keeps exactly one narrow !important (the bottom-edge repaint)');
});
