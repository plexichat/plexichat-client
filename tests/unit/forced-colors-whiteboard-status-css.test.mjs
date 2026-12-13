/**
 * Whiteboard status pill in Windows High Contrast (`forced-colors: active`).
 *
 * open-close.js paints the toolbar state as a `.whiteboard-status <state>`
 * pill (live / readonly) whose state cue is an author wash + ink, with no
 * border on the base pill. forced-colors collapses each wash/ink to the
 * system Canvas / CanvasText pair: the pill boundary disappears against the
 * toolbar and both states read with the same ink. whiteboard.css now remaps
 * each state to the same distinct system inks the sibling status pills use
 * (`.Join-status`, `.profile-status`: live -> Highlight, readonly ->
 * ButtonText) and gives the pill a CanvasText edge. Normal themes are
 * untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/whiteboard.css', import.meta.url),
    'utf8',
);

function balancedFrom(source, open) {
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced block');
}

/** Body of the first `@media (forced-colors: active)` block covering `selector`. */
function forcedBlockFor(source, selector) {
    const marker = '@media (forced-colors: active)';
    let from = 0;
    for (;;) {
        const start = source.indexOf(marker, from);
        assert.notEqual(start, -1, `no forced-colors block covers ${selector}`);
        const body = balancedFrom(source, source.indexOf('{', start));
        if (body.includes(selector)) return body;
        from = start + marker.length;
    }
}

function ruleBodyFor(source, selector) {
    const at = source.indexOf(`${selector} {`);
    assert.notEqual(at, -1, `${selector} not found`);
    return balancedFrom(source, source.indexOf('{', at));
}

const STATES = [
    ['live', 'var(--success)', 'Highlight'],
    ['readonly', 'var(--error)', 'ButtonText'],
];

test('normal theme defines both whiteboard-status states with author inks and no pill border', () => {
    for (const [state, ink] of STATES) {
        const body = ruleBodyFor(css, `.whiteboard-status.${state}`);
        assert.ok(body.includes('color:'), `${state} sets an ink`);
        assert.ok(body.includes(ink), `${state} uses author ink ${ink}`);
        assert.ok(body.includes('background:'), `${state} uses an author wash`);
    }
    assert.doesNotMatch(
        ruleBodyFor(css, '.whiteboard-status'),
        /border\s*:/,
        'base pill has no border in normal theming, so its boundary relies on the wash',
    );
});

test('forced-colors remaps each whiteboard-status state to a distinct system ink', () => {
    const block = forcedBlockFor(css, '.whiteboard-status.live');
    const inks = new Set();
    for (const [state, , ink] of STATES) {
        const match = block.match(
            new RegExp(`\\.whiteboard-status\\.${state}\\s*\\{\\s*color:\\s*([A-Za-z]+)\\s*;`),
        );
        assert.notEqual(match, null, `${state} has a forced-colors colour`);
        assert.equal(match[1], ink, `${state} uses the sibling-pill system ink`);
        inks.add(match[1]);
    }
    assert.equal(inks.size, STATES.length, 'every state reads distinctly in forced-colors');
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the whiteboard-status remap');
});

test('forced-colors gives the whiteboard-status pill a visible boundary', () => {
    const block = forcedBlockFor(css, '.whiteboard-status.live');
    assert.match(
        block,
        /\.whiteboard-status\s*\{\s*border:\s*1px solid CanvasText\s*;/,
        'pill gets a system edge so its boundary survives the Canvas wash',
    );
});

test('the forced-colors remap follows the normal whiteboard-status rules so it wins the cascade', () => {
    const normalReadonly = css.indexOf('.whiteboard-status.readonly {');
    const forcedLive = css.indexOf('.whiteboard-status.live { color: Highlight; }');
    assert.notEqual(normalReadonly, -1, 'normal readonly rule exists');
    assert.notEqual(forcedLive, -1, 'forced live rule exists');
    assert.equal(forcedLive > normalReadonly, true,
        'equal-specificity forced rules must come after the normal rules');
});
