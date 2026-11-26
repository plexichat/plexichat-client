/**
 * Composer attachment preview: the remove badge must stay inside its tile.
 *
 * `.attachment-preview-item` is a 100x100 flex column with `overflow: hidden`
 * so the thumbnail and dark label band are cropped to the 8px radius. The
 * `.remove-attachment` "x" badge is an absolutely positioned child of that
 * tile. With `top: -4px; right: -4px` it hung outside the tile's padding box,
 * so the tile's own `overflow: hidden` clipped the badge's top-right corner and
 * part of its hit area: it rendered as a cut-off circle and the outside sliver
 * was unclickable. `z-index: 5` cannot escape an ancestor clip.
 *
 * Fix: park the badge just inside the tile (`top: 4px; right: 4px`). Scalar
 * CSS-text assertions only — no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration block of an exact selector, ignoring comments. */
function rule(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    return match[2];
}

/** Value of a single declaration inside a block. */
function valueOf(block, prop) {
    const match = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'm').exec(block);
    assert.ok(match, `missing declaration: ${prop}`);
    return match[1].trim();
}

test('preview tile still crops its thumbnail at the rounded corner', () => {
    assert.match(
        rule('.attachment-preview-item'),
        /overflow:\s*hidden\b/,
        'tile must keep clipping the image/label to its 8px radius',
    );
});

test('remove badge stays inside the clipping tile so it is not cut off', () => {
    const btn = rule('.remove-attachment');
    assert.match(btn, /position:\s*absolute\b/, 'badge must remain positioned over the tile corner');

    for (const prop of ['top', 'right']) {
        const value = valueOf(btn, prop);
        const px = Number.parseFloat(value);
        assert.ok(Number.isFinite(px), `${prop} must be a length (got "${value}")`);
        assert.ok(
            px >= 0,
            `${prop} must be non-negative so the badge stays inside the overflow:hidden tile (got "${value}")`,
        );
    }
});

test('badge layering and 20px hit area are preserved', () => {
    const btn = rule('.remove-attachment');
    assert.match(btn, /z-index:\s*5\b/, 'badge must stay above the thumbnail');
    assert.match(btn, /width:\s*20px\b/, 'badge hit area must stay 20px');
    assert.match(btn, /height:\s*20px\b/, 'badge hit area must stay 20px');
});
