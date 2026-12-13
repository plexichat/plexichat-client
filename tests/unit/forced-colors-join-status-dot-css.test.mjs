/**
 * Join-panel status pill in Windows High Contrast (`forced-colors: active`).
 *
 * join.js paints each Join's state as a `.Join-status <state>` pill
 * (active / pending / broken, admitted by JOIN_KNOWN_STATUSES) whose state
 * cue is an author wash + ink, plus a 6px dot on the active pill drawn with
 * a bare author background (`.Join-status.active::before`). forced-colors
 * collapses each wash/ink to the system Canvas / CanvasText pair: the pill
 * boundary disappears (no border was declared), every state reads with the
 * same ink, and the active dot vanishes against its own pill. join.css now
 * remaps each state to the same distinct system inks the sibling presence
 * indicators use, keeps the active dot on its state's ink, and gives the
 * pill a CanvasText edge. Normal themes are untouched.
 *
 * Stylesheet text only -- scalar/boolean assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/join.css', import.meta.url),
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
    ['active', '#00b894', 'Highlight'],
    ['pending', 'var(--warning)', 'LinkText'],
    ['broken', 'var(--danger-hover)', 'ButtonText'],
];

test('normal theme defines all three Join-status states with author inks', () => {
    for (const [state, ink] of STATES) {
        const body = ruleBodyFor(css, `.Join-status.${state}`);
        assert.ok(body.includes(`color:`), `${state} sets an ink`);
        assert.ok(body.includes(ink), `${state} uses author ink ${ink}`);
    }
    assert.match(
        ruleBodyFor(css, '.Join-status.active::before'),
        /background:\s*#00b894\s*;/,
        'active dot has its own author background to remap',
    );
});

test('forced-colors remaps each Join-status state to a distinct system ink', () => {
    const block = forcedBlockFor(css, '.Join-status.active');
    const inks = new Set();
    for (const [state, , ink] of STATES) {
        const match = block.match(
            new RegExp(`\\.Join-status\\.${state}\\s*\\{\\s*color:\\s*([A-Za-z]+)\\s*;`),
        );
        assert.notEqual(match, null, `${state} has a forced-colors colour`);
        assert.equal(match[1], ink, `${state} uses the sibling-dot system ink`);
        inks.add(match[1]);
    }
    assert.equal(inks.size, STATES.length, 'every state reads distinctly in forced-colors');
    assert.doesNotMatch(block, /var\(--/,
        'no author colour token survives inside the Join-status remap');
});

test('forced-colors keeps the active dot and the pill boundary visible', () => {
    const block = forcedBlockFor(css, '.Join-status.active::before');
    assert.match(
        block,
        /\.Join-status\.active::before\s*\{\s*background:\s*Highlight\s*;/,
        'active dot is remapped off Canvas so it no longer vanishes on the pill',
    );
    assert.match(
        block,
        /\.Join-status\s*\{\s*border:\s*1px solid CanvasText\s*;/,
        'pill gets a system edge so its boundary survives the Canvas wash',
    );
});

test('the forced-colors remap follows the normal Join-status rules so it wins the cascade', () => {
    const normalBroken = css.indexOf('.Join-status.broken {');
    const forcedActive = css.indexOf('.Join-status.active { color: Highlight; }');
    assert.notEqual(normalBroken, -1, 'normal broken rule exists');
    assert.notEqual(forcedActive, -1, 'forced active rule exists');
    assert.equal(forcedActive > normalBroken, true,
        'equal-specificity forced rules must come after the normal rules');
});
