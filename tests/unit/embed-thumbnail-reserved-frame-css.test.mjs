/**
 * Chat embed thumbnails: reserve a frame before the <img> loads.
 *
 * `MessageParser.renderGenericEmbed()` / `renderServerInviteEmbed()` insert
 * `<img src="…">` into `<div class="embed-thumbnail">` for every link preview
 * and server invite shown in a message. A replaced element with no intrinsic
 * width/height contributes zero height until its bytes arrive, so each loaded
 * thumbnail grew the `.embed-content` flex row and pushed every later message
 * down — a classic CLS regression on a high-frequency render path.
 *
 * The frame must be square and token-backed (no guessed pixel literal), and
 * the image must keep its own aspect ratio inside it (`contain`, not `cover`)
 * so the loaded appearance is not cropped or stretched.
 *
 * Scalar CSS-contract assertions only: the stylesheet is read as text and the
 * rule bodies are asserted as strings. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'features/messages.css'),
    'utf8',
);

/** Return the declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in features/messages.css`);
    return match[2];
}

const frameRule = () => ruleBody(CSS, '.message-embed .embed-thumbnail');
const imageRule = () => ruleBody(CSS, '.message-embed .embed-thumbnail img');

test('embed thumbnail reserves a square, token-backed frame before load', () => {
    const frame = frameRule();
    assert.match(
        frame,
        /aspect-ratio:\s*1(?:\s*\/\s*1)?\s*;/,
        'thumbnail frame must declare a square aspect-ratio so height is reserved before the image loads',
    );
    assert.match(
        frame,
        /width:\s*var\(--[a-z0-9-]+\)\s*;/,
        'frame width must come from an existing design token, not a guessed pixel literal',
    );
    assert.doesNotMatch(
        frame,
        /width:\s*\d+px\s*;/,
        'no hardcoded pixel width',
    );
});

test('loaded thumbnail keeps its aspect ratio inside the reserved frame', () => {
    const image = imageRule();
    assert.match(image, /width:\s*100%\s*;/, 'image fills the reserved frame width');
    assert.match(image, /height:\s*100%\s*;/, 'image fills the reserved frame height');
    assert.match(
        image,
        /object-fit:\s*contain\s*;/,
        'contain keeps the loaded thumbnail uncropped and undistorted',
    );
});
