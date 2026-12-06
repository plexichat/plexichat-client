/**
 * Video/gifv embed poster frame must hug its image instead of stretching to
 * the text column's height.
 *
 * `MessageParser.renderGenericEmbed()` emits `.embed-video-poster` as a flex
 * item beside `.embed-body` inside `.embed-content`. The row keeps the default
 * `align-items: stretch`, so with a taller text column (a wrapped title and
 * description at a narrow card width) the poster frame grew far past its
 * 16:9 image: the frame became a tall strip, the image sat at its top and the
 * play badge centred in the empty space below the image. The reserved
 * `.embed-thumbnail` frame already pins itself with `align-self: flex-start`
 * for exactly this reason; the poster never got the same treatment. Pin it to
 * the top so its box hugs the image and the badge overlays the image centre.
 *
 * Scalar CSS-text assertions only; the stylesheet is read as text and rule
 * bodies are compared as strings. No happy-dom DOM diffing.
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
const PARSER = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/js/modules/messages', import.meta.url)), 'message-parser.js'),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in features/messages.css`);
    return match[2];
}

test('renderer actually emits a video poster (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-video-poster"/, 'video embeds must render .embed-video-poster for this rule to matter');
});

test('video poster frame is pinned to the top of the flex row', () => {
    const poster = ruleBody(CSS, '.message-embed .embed-video-poster');
    assert.match(poster, /align-self:\s*flex-start\s*;/, 'poster must not stretch to the text column height');
    assert.match(poster, /position:\s*relative\s*;/, 'poster stays the badge positioning context');
    assert.match(poster, /min-width:\s*0\s*;/, 'poster must still shrink below the image intrinsic width');
    assert.match(poster, /max-width:\s*100%\s*;/, 'poster must still be capped at the card width');
    assert.match(poster, /overflow:\s*hidden\s*;/, 'poster must still clip its image to the rounded frame');
});

test('already-fixed embed surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /align-self:\s*flex-start\s*;/, 'square thumbnail frame keeps its alignment fix');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\s*;/, 'thumbnail frame stays square');
    const badge = ruleBody(CSS, '.message-embed .embed-video-badge');
    assert.match(badge, /position:\s*absolute\s*;/, 'play badge stays out of flow');
    assert.match(badge, /top:\s*50%\s*;/, 'play badge keeps vertical centering');
    assert.match(badge, /left:\s*50%\s*;/, 'play badge keeps horizontal centering');
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /min-width:\s*0\b/, 'body wrap fix preserved');
});
