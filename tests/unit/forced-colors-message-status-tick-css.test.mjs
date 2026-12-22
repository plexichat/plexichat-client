/**
 * Windows High Contrast / `forced-colors: active`: message delivery ticks.
 *
 * `.status-icon` marks a sent / delivered / read receipt with an author ink
 * token only (`--text-muted`, `--accent`, `--success`) plus the double-check
 * glyph shared by delivered and read. forced-colors collapses every author
 * colour to CanvasText, so delivered and read render as the exact same tick
 * (verified in Chromium with forced-colors emulation: identical pixel
 * buffers) even though read is also a button that opens the readers list.
 * messages.css now remaps each state to a distinct system ink while the
 * normal-theme tokens stay untouched.
 *
 * Stylesheet-text assertions only (scalar/boolean), no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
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

/** Declaration block for an exact selector (comments stripped, line-anchored). */
function ruleBodyFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    return balancedFrom(plain, plain.indexOf('{', match.index));
}

const STATES = [
    ['sent', '--text-muted', 'GrayText'],
    ['delivered', '--accent', 'CanvasText'],
    ['read', '--success', 'Highlight'],
];

test('normal theme keeps the token ink for every tick state', () => {
    for (const [state, token] of STATES) {
        assert.match(
            ruleBodyFor(css, `.status-icon.${state}`),
            new RegExp(`color:\\s*var\\(${token.replaceAll('-', '\\-')}\\)\\s*;`),
            state,
        );
    }
});

test('forced-colors gives delivered and read distinct system inks', () => {
    const block = forcedBlockFor(css, '.status-icon.read');
    const inks = new Set();
    for (const [state, , ink] of STATES) {
        const match = block.match(
            new RegExp(`\\.status-icon\\.${state}\\s*\\{\\s*color:\\s*([A-Za-z]+)\\s*;`),
        );
        assert.notEqual(match, null, `${state} has a forced-colors ink`);
        assert.equal(match[1], ink, `${state} uses its system ink`);
        inks.add(match[1]);
    }
    assert.equal(inks.size, STATES.length, 'every receipt state reads distinctly in forced-colors');
    assert.doesNotMatch(block, /\.status-icon\.[a-z]+\s*\{[^}]*var\(--/,
        'no author colour token survives inside the tick remap');
});

test('the forced-colors remap follows the normal tick rules so it wins the cascade', () => {
    const normalRead = css.indexOf('.status-icon.read {');
    const forced = css.indexOf('@media (forced-colors: active) {\n  .status-icon.sent');
    assert.notEqual(normalRead, -1, 'normal read rule exists');
    assert.notEqual(forced, -1, 'forced tick block exists');
    assert.equal(forced > normalRead, true,
        'equal-specificity forced rules must come after the normal rules');
});
