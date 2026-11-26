/**
 * Windows High Contrast / `forced-colors: active` presence indicator regression.
 *
 * Member presence dots (`.presence-dot`, `.member-status`) encode online / idle /
 * dnd / offline purely through background colour. forced-colors collapses all
 * author backgrounds to a single system colour, so every state looks identical.
 * members.css now maps each state to a distinct system colour and adds a
 * CanvasText edge, while leaving the normal-theme colours untouched.
 *
 * Tests inspect the stylesheet text only (scalar/boolean assertions, no DOM).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(
    new URL('../../src/css/features/members.css', import.meta.url),
    'utf8',
);

/** Declaration body of the `@media (forced-colors: active)` block. */
function forcedColorsBlock(source) {
    const start = source.indexOf('@media (forced-colors: active)');
    assert.notEqual(start, -1, 'expected a forced-colors media block in members.css');
    const open = source.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    throw new Error('unbalanced forced-colors media block');
}

test('normal theme still uses the original token-based presence colours', () => {
    assert.equal(/\.member-avatar \.presence-dot\.online\s*\{\s*background:\s*var\(--success\)/.test(css), true);
    assert.equal(/\.member-status\.away\s*\{\s*background:\s*var\(--warning\)/.test(css), true);
    assert.equal(/\.member-status\.busy\s*\{\s*background:\s*var\(--error\)/.test(css), true);
});

test('forced-colors maps each presence state to a distinct system colour', () => {
    const block = forcedColorsBlock(css);

    assert.equal(/border:\s*1px\s+solid\s+CanvasText\s*;/.test(block), true,
        'dots need a system-colour edge so they remain visible on the avatar halo');
    assert.equal(/background:\s*Highlight\s*;/.test(block), true, 'online');
    assert.equal(/background:\s*LinkText\s*;/.test(block), true, 'idle/away');
    assert.equal(/background:\s*ButtonText\s*;/.test(block), true, 'dnd/busy');
    assert.equal(/background:\s*GrayText\s*;/.test(block), true, 'offline/invisible');

    const states = ['Highlight', 'LinkText', 'ButtonText', 'GrayText'];
    const unique = new Set(states);
    assert.equal(unique.size, states.length, 'state colours must be distinct');
    assert.equal(block.includes('var(--success)'), false,
        'author colours are collapsed in forced-colors and must not be relied on');
});
