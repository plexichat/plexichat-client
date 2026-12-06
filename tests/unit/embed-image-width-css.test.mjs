/**
 * Generic embed image: a large OG image must scale to the embed card instead
 * of overflowing it.
 *
 * `MessageParser.renderGenericEmbed()` emits a bare `<img>` inside
 * `<div class="embed-image">` for an embed's main image. That class had no CSS
 * rule: as an in-flow replaced element it kept its intrinsic width inside the
 * shrinkable `.embed-body` flex item and was clipped by `.message-embed`'s
 * `overflow: hidden` at narrow widths (WCAG 1.4.10). The fix lets the image
 * shrink to the card and preserve its aspect ratio.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
);
const PARSER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-parser.js', import.meta.url)),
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

test('renderer actually emits a bare embed image (non-vacuity)', () => {
    assert.match(
        PARSER,
        /<div class="embed-image"><img /,
        'generic embeds must render a main <img> for this rule to constrain',
    );
});

test('large embed images shrink to the card and keep their aspect ratio', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-image img');
    assert.match(rule, /display:\s*block\s*;/, 'image must be block, removing the inline baseline gap');
    assert.match(rule, /max-width:\s*100%\s*;/, 'image must not exceed the card width');
    assert.match(rule, /height:\s*auto\s*;/, 'image must keep its intrinsic aspect ratio');
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail-fallback'), /justify-content:\s*center\b/, 'fallback centering fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'field stack fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
});
