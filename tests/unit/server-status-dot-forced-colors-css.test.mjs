/**
 * Windows High Contrast / `forced-colors: active` regression for the inline
 * server-reachability dot in components/inputs.css.
 *
 * `.server-status-dot` marks its state only with an author `background` token
 * (muted / success / error). forced-colors collapses every author background
 * to the system Canvas colour, and the ok/err cut-outs are painted with
 * `--bg-primary`, itself forced to Canvas, so all states rendered as the same
 * plain disc and the indicator vanished. The guard maps each state to the
 * distinct system colours used by the sibling presence indicators and gives
 * the dot a CanvasText edge, leaving normal theming and the shape cues intact.
 *
 * Scalar stylesheet-text assertions only (no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/components/inputs.css', import.meta.url),
    'utf8',
);
const MARKER = '@media (forced-colors: active)';

/** Brace-balanced body of the block that opens at `from` (index of `{`). */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

/** Body of the forced-colors block that mentions `selector`, or fail. */
function forcedColorsBlockFor(source, selector) {
    const blocks = [];
    let from = 0;
    while (true) {
        const at = source.indexOf(MARKER, from);
        if (at === -1) break;
        const body = blockBody(source, at);
        blocks.push(body);
        if (body.includes(selector)) return { body, start: at };
        from = at + MARKER.length;
    }
    assert.fail(`no forced-colors block covers ${selector}`);
}

/** Declaration body for an exact selector inside `source` (grouped-safe). */
function ruleFor(source, selector) {
    const marker = `${selector} {`;
    let from = 0;
    while (from < source.length) {
        const at = source.indexOf(marker, from);
        if (at === -1) break;
        from = at + 1;
        let prev = at - 1;
        while (prev >= 0 && /\s/.test(source[prev])) prev -= 1;
        if (source[prev] === ',') continue;
        return blockBody(source, at + marker.length - 1);
    }
    assert.fail(`${selector} not found`);
}

test('forced-colors maps every reachability state to a distinct system colour', () => {
    const { body } = forcedColorsBlockFor(css, '.server-status-dot');

    assert.equal(body.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not be relied on');
    assert.match(ruleFor(body, '.server-status-dot'), /border:\s*1px solid CanvasText\s*;/,
        'a CanvasText edge keeps the dot visible');
    assert.match(ruleFor(body, '.server-status-dot'), /background:\s*Canvas\s*;/,
        'the resting fill must be the system canvas colour');
    assert.match(ruleFor(body, '.server-status-dot.checking'), /background:\s*CanvasText\s*;/,
        'checking');
    assert.match(ruleFor(body, '.server-status-dot.ok'), /background:\s*Highlight\s*;/,
        'ok');
    assert.match(ruleFor(body, '.server-status-dot.err'), /background:\s*ButtonText\s*;/,
        'err');

    const states = ['CanvasText', 'Highlight', 'ButtonText'];
    assert.equal(new Set(states).size, states.length,
        'every state must map to a different system colour');
});

test('the guard is additive: normal tokens and shape cues are untouched', () => {
    const { start } = forcedColorsBlockFor(css, '.server-status-dot');

    assert.match(ruleFor(css.slice(0, start), '.server-status-dot.ok'),
        /background:\s*var\(--success/,
        'the normal-theme ok fill must stay untouched');
    assert.match(ruleFor(css.slice(0, start), '.server-status-dot.err'),
        /background:\s*var\(--error/,
        'the normal-theme err fill must stay untouched');
    assert.match(ruleFor(css.slice(0, start), '.server-status-dot.ok::after'),
        /inset:\s*2px\s*;/,
        'the ok cut-out silhouette must stay untouched');
    assert.match(ruleFor(css.slice(0, start), '.server-status-dot.err::after'),
        /inset:\s*3px 0\s*;/,
        'the err cut-out silhouette must stay untouched');

    assert.equal(start > css.indexOf('.server-status-dot.err::after'),
        true,
        'the forced-colors block must come after the normal-theme shape cues');
});
