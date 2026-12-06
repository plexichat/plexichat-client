/**
 * PlexiStash viewer: embedded video preview aspect-ratio regression.
 *
 * `.plexistash-viewer-body .plexistash-preview-media` is a <video> with
 * `width: 100%` and `max-height: 76vh`. When a tall video's intrinsic ratio
 * makes its scaled height exceed the 76vh cap, the box becomes wider than the
 * video's true ratio. Replaced elements default to `object-fit: fill`, so the
 * frames stretch and the embedded media preview is visually distorted.
 *
 * The sibling `.plexistash-preview-image` rule in the same file already uses
 * `object-fit: contain`; the video preview must mirror it so tall media
 * letterboxes instead of stretching.
 *
 * Scalar CSS-contract checks only: the stylesheet is read as text and the
 * rule body is asserted as a string. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'suite/plexistash.css'),
    'utf8',
);

/** Return the declaration body of the first exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in plexistash.css`);
    return match[2];
}

const mediaRule = () => ruleBody(CSS, '.plexistash-viewer-body .plexistash-preview-media');
const imageRule = () => ruleBody(CSS, '.plexistash-viewer-body .plexistash-preview-image');

test('video preview preserves aspect ratio when the height cap applies', () => {
    assert.match(
        mediaRule(),
        /object-fit:\s*contain\b/,
        'video preview must declare `object-fit: contain` so tall media letterboxes instead of stretching',
    );
});

test('video preview mirrors the image preview sizing contract', () => {
    const video = mediaRule();
    const image = imageRule();
    assert.match(image, /max-height:\s*76vh\b/, 'image preview should still cap height at 76vh');
    assert.match(video, /max-height:\s*76vh\b/, 'video preview should cap height at 76vh');
    assert.match(video, /object-fit:\s*contain\b/, 'video preview should mirror the image preview `object-fit: contain`');
});
