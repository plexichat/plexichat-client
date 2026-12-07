/**
 * Video/gifv embed poster + play badge: the poster must shrink to the card and
 * the play glyph must overlay its center.
 *
 * `MessageParser.renderGenericEmbed()` emits a static `.embed-video-poster`
 * (a block <img> inside a link) and a `.embed-video-badge` play glyph for video
 * and gifv link previews. Neither class had a CSS rule. As a flex item beside
 * `.embed-body` with no `min-width: 0`, an intrinsic-size poster refused to
 * shrink, widening `.embed-content` past `.message-embed`'s `overflow: hidden`
 * cap so the title/description/footer were clipped. The badge, an inline
 * sibling after the block image, rendered below the poster instead of on it.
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

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in features/messages.css`);
    return match[2];
}

test('video poster is a shrinkable positioning context inside the embed card', () => {
    const poster = ruleBody(CSS, '.message-embed .embed-video-poster');
    assert.match(poster, /position:\s*relative\s*;/, 'poster must anchor the absolutely positioned badge');
    assert.match(poster, /min-width:\s*0\s*;/, 'flex item must shrink below the image intrinsic width');
    assert.match(poster, /max-width:\s*100%\s*;/, 'poster must not exceed the card width');
    assert.match(poster, /overflow:\s*hidden\s*;/, 'poster must clip its image to the rounded frame');
});

test('play badge is centered over the poster instead of sitting below it', () => {
    const badge = ruleBody(CSS, '.message-embed .embed-video-badge');
    assert.match(badge, /position:\s*absolute\s*;/, 'badge must be taken out of flow');
    assert.match(badge, /top:\s*50%\s*;/, 'badge vertical center');
    assert.match(badge, /left:\s*50%\s*;/, 'badge horizontal center');
    assert.match(badge, /transform:\s*translate\(\s*-50%\s*,\s*-50%\s*\)\s*;/, 'badge must be offset by half its own size');
});

test('already-fixed embed surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame fix preserved');
});
