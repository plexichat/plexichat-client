/**
 * Composer attachment preview: the queued-file thumbnail must show the whole
 * image, not a cropped slice.
 *
 * `.attachment-preview-item` is a fixed 100x100 tile whose two-line label band
 * (`.file-info`) takes ~36px, leaving a short, wide (~98x62)
 * `.preview-image-wrapper` for the thumbnail. The img filled that box with
 * `object-fit: cover`, which uniformly scales the source to *cover* the box and
 * crops the overflow: a portrait upload became a thin horizontal strip and a
 * square upload lost its top/bottom, so the composer chip no longer showed the
 * file the user was about to send. Every other preview surface in the app
 * (`.attachment-preview`, `.message-embed .embed-thumbnail img`) already uses
 * `contain` for exactly this reason.
 *
 * Fix: use `object-fit: contain` so the whole image is visible inside the
 * reserved frame. Scalar CSS-text assertions only — no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration block of an exact selector, with comments stripped. */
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

test('composer thumbnail still fills its reserved frame', () => {
    const img = rule('.preview-image-wrapper img');
    assert.match(img, /width:\s*100%\s*;/, 'thumbnail fills the frame width');
    assert.match(img, /height:\s*100%\s*;/, 'thumbnail fills the frame height');
});

test('composer thumbnail shows the whole image instead of cropping it', () => {
    const fit = valueOf(rule('.preview-image-wrapper img'), 'object-fit');
    assert.equal(fit, 'contain', 'object-fit must keep the entire queued image visible');
    assert.doesNotMatch(fit, /cover/, 'cover crops the upload to the short label band');
});

test('composer thumbnail agrees with the other attachment preview surfaces', () => {
    const fit = valueOf(rule('.preview-image-wrapper img'), 'object-fit');
    for (const selector of ['.attachment-preview', '.message-embed .embed-thumbnail img']) {
        assert.equal(
            valueOf(rule(selector), 'object-fit'),
            fit,
            `${selector} and the composer thumbnail must use the same object-fit`,
        );
    }
});
