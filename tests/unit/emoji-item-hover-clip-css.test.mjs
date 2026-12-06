/**
 * Emoji hover emphasis must stay inside the picker's clipping context.
 *
 * `.emoji-picker` clips with `overflow: hidden` and `#emoji-grid.emoji-grid`
 * scrolls under `overflow-y: auto` + `contain: layout paint`. A hover scale of
 * 1.12 on `.emoji-item` pushed edge/corner glyphs past that clip, so the
 * hovered emoji was cut off and unreadable. Emphasis is now an inset ring that
 * stays within the 36px tile; the background highlight and the `:active`
 * shrink are preserved.
 *
 * Reads the stylesheet directly - scalar/attribute assertions only, no DOM
 * and no deep-diff of parsed style objects.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(
    new URL('../../src/css/components/emoji-picker.css', import.meta.url),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector. */
function blockFor(selector) {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

test('non-vacuity: the picker and grid still clip overflow', () => {
    assert.match(
        blockFor('.emoji-picker'),
        /overflow:\s*hidden\s*;/,
        'picker still clips; enlarging a child cannot be allowed',
    );
    assert.match(
        blockFor('.emoji-grid'),
        /contain:\s*layout paint\s*;/,
        'grid still paint-contains its tiles',
    );
});

test('hover emphasis is an inset ring, not an enlarging scale', () => {
    const hover = blockFor('.emoji-item:hover');
    assert.doesNotMatch(
        hover,
        /transform:\s*scale\(/,
        'no scale-up that can be clipped by the picker/grid',
    );
    assert.match(
        hover,
        /background:\s*var\(--surface-selected\)/,
        'original hover fill is preserved',
    );
    assert.match(
        hover,
        /box-shadow:\s*inset\s+0\s+0\s+0\s+2px\s+var\(--accent\)\s*;/,
        'inset ring keeps the emphasis inside the 36px tile',
    );
});

test('press feedback shrink is preserved', () => {
    assert.match(blockFor('.emoji-item:active'), /transform:\s*scale\(0\.92\)/);
});

test('the ring is transitioned for a smooth highlight', () => {
    assert.match(
        blockFor('.emoji-item'),
        /box-shadow var\(--dur-fast\) var\(--ease-out\)/,
    );
});
