/**
 * Message audio attachment: the native player must not share the filename row.
 *
 * `renderAttachment()` emits `<audio controls>` inside `.audio-info`, which the
 * non-footer filename reflow fix turned into a single-line flex row. A native
 * player has a UA intrinsic width (~300px) with `min-width: auto`, so it could
 * not shrink: it sat beside the filename, squeezed the name to a few pixels and
 * pushed the row past the clipped `.attachment` card (WCAG 1.4.10). The fix lets
 * the row wrap and gives the player a full-width line of its own.
 *
 * Scalar CSS-text assertions only. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Every declaration block whose selector list contains `selector` exactly. */
function blocksFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /(^|\})([^{}]+)\{([\s\S]*?)\}/gm;
    const found = [];
    let match;
    while ((match = re.exec(plain)) !== null) {
        const selectors = match[2].split(',').map(s => s.trim());
        if (selectors.includes(selector)) found.push(match[3]);
    }
    return found;
}

test('native audio player is scoped and forced onto its own full-width line', () => {
    const blocks = blocksFor('.attachment-audio .audio-info audio');
    assert.equal(blocks.length, 1, 'expected one scoped rule for the message audio player');
    const block = blocks[0];
    assert.match(block, /flex:\s*0 0 100%\s*;/, 'player must take a whole flex line');
    assert.match(block, /min-width:\s*0\s*;/, 'player must be allowed to shrink below its UA intrinsic width');
    assert.match(block, /width:\s*100%\s*;/, 'player must fill the row it wraps to');
});

test('audio info row wraps so the player can drop below the filename', () => {
    const blocks = blocksFor('.attachment-audio .audio-info');
    assert.ok(blocks.length >= 2, 'both the filename rule and the wrap rule must be present');
    assert.ok(
        blocks.some(b => /flex-wrap:\s*wrap\s*;/.test(b)),
        'the row must allow the player to wrap onto a second line',
    );
});

test('already-fixed attachment surfaces remain intact', () => {
    const row = blocksFor('.attachment-audio .audio-info').find(b => /display:\s*flex\b/.test(b));
    assert.ok(row, 'filename reflow row stays flex');
    assert.match(row, /min-width:\s*0\b/, 'filename row keeps its shrink floor');
    assert.doesNotMatch(row, /white-space:\s*nowrap\b/, 'row must not force nowrap');

    const name = blocksFor('.attachment-name')[0];
    assert.match(name, /min-width:\s*0\b/, 'filename ellipsis fix preserved');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'filename ellipsis preserved');
    assert.match(blocksFor('.attachment')[0], /overflow:\s*hidden\b/, 'card keeps clipping its contents');
});
