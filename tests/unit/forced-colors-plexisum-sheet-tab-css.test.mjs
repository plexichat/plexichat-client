/**
 * Windows High Contrast / `forced-colors: active` active PlexiSum sheet-tab
 * regression.
 *
 * `.plexisum-sheet-tab.is-active` marks the open sheet only with an author
 * background (`--bg-elevated`), an ink change, a `border-bottom-color`
 * matching that background, and a subtle font-weight bump (600); every tab
 * keeps the same real 1px border from the shared base rule. forced-colors
 * collapses author backgrounds to the system Canvas colour and forces
 * text/border colours to CanvasText, so the active tab then looks
 * identical to its siblings apart from the weight and the open-sheet
 * selection disappears (the same failure mode as the fixed channel-item).
 * plexisum.css now redraws the active tab with the Highlight /
 * HighlightText system colours plus a real 2px CanvasText bottom border
 * inside a forced-colors block, leaving the normal theme alone. This is
 * the sheet-tab sibling of the earlier plexiscript file-tab fix.
 *
 * Tests inspect the stylesheet as text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/suite/plexisum.css', import.meta.url),
    'utf8',
);

const selector = '.plexisum-sheet-tab.is-active';

/** Declaration body for an exact selector prelude (brace-balanced). */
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

test('normal-theme active sheet tab is author-colour only with no surviving edge', () => {
    const active = ruleFor(css, selector);

    assert.equal(/background:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'the active tab relies on an author background token');
    assert.equal(/color:\s*var\(--text-primary\)\s*;/.test(active), true,
        'the active tab relies on an author ink token');
    assert.equal(/border-bottom-color:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'the only border change repaints the bottom edge with the fill token');
    assert.equal(/font-weight:\s*600\s*;/.test(active), true,
        'a subtle weight bump is the only non-colour cue');
    assert.equal(/(^|[^-;{])border\s*:/.test(active), false,
        'the active tab declares no border shorthand');
    assert.equal(/border-bottom\s*:/.test(active), false,
        'the active tab declares no real bottom-border width to survive forced-colors');
    assert.equal(/box-shadow\s*:/.test(active), false,
        'the active tab has no box-shadow cue to survive forced-colors');
    assert.equal(/border:\s*1px\s+solid\s+var\(--border\)\s*;/.test(css), true,
        'every sheet tab shares the same real 1px border from the base rule');
});

test('forced-colors redraws the active sheet tab with system colours and a bottom edge', () => {
    const block = forcedColorsBlockFor(css, selector);

    assert.equal(block.includes(selector), true,
        `${selector} is covered by the forced-colors rule`);
    assert.equal(/background:\s*Highlight\s*;/.test(block), true,
        'Highlight gives the active tab a distinguishable system-colour fill');
    assert.equal(/color:\s*HighlightText\s*;/.test(block), true,
        'text must stay legible on the Highlight fill');
    assert.equal(/border-bottom:\s*2px\s+solid\s+CanvasText\s*;/.test(block), true,
        'a real 2px CanvasText bottom border keeps the edge cue on a uniform Canvas');
    assert.equal(block.includes('var(--'), false,
        'author colour tokens are collapsed in forced-colors and must not be relied on');
});

test('normal theme is unchanged by the forced-colors rule', () => {
    const baseIndex = css.indexOf(`${selector} {`);
    const mediaIndex = css.indexOf('@media (forced-colors: active)', baseIndex);
    assert.equal(mediaIndex > baseIndex, true,
        'the forced-colors block must come after the base active-tab rule');

    const active = ruleFor(css, selector);
    assert.equal(/background:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'the base rule still uses its original author fill token');
    assert.equal(/border-bottom-color:\s*var\(--bg-elevated\)\s*;/.test(active), true,
        'the base rule still repaints only the bottom-border colour');
    assert.equal(/border-bottom\s*:/.test(active), false,
        'the base rule gained no real bottom border outside forced-colors');
});
