/**
 * Embed thumbnails must keep the reserved square frame.
 *
 * `MessageParser.renderGenericEmbed()` / `renderServerInviteEmbed()` insert a
 * bare `<img src>` into `<div class="embed-thumbnail">` inside
 * `.embed-content` (a row flex container). The frame declares
 * `aspect-ratio: 1` and a token width but no `align-self`, so it inherited the
 * row's default `align-items: stretch`: its used height followed the taller
 * `.embed-body` while its width stayed at the token value. The "square" frame
 * became a tall strip and the contained `object-fit: contain` image was
 * letterboxed instead of filling a square avatar slot.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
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

test('renderer actually emits an embed thumbnail (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-thumbnail"/, 'embeds must render .embed-thumbnail for this rule to matter');
});

test('reserved thumbnail frame opts out of the flex row stretch', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-thumbnail');
    assert.match(rule, /aspect-ratio:\s*1\s*;/, 'square reserved frame must be kept');
    assert.match(rule, /width:\s*var\(--[a-z0-9-]+\)\s*;/, 'token-backed frame width preserved');
    assert.match(
        rule,
        /align-self:\s*flex-start\s*;/,
        'frame must pin to the top of the row so it is not stretched to the body height',
    );
    assert.doesNotMatch(
        ruleBody(CSS, '.embed-content'),
        /align-items:\s*stretch/,
        'the row must not force stretch on the reserved square frame',
    );
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card keeps clipping');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail img'), /object-fit:\s*contain\s*;/, 'image fit preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail-fallback'), /justify-content:\s*center\b/, 'fallback centering preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'field stack preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-image img'), /max-width:\s*100%\s*;/, 'generic image fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /color:\s*var\(--text-muted\)\s*;/, 'footer de-emphasis preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-title'), /font-weight:\s*var\(--weight-semibold\)\s*;/, 'title heading preserved');
    assert.match(ruleBody(CSS, '.message-embed.greyed-out'), /opacity:\s*0?\.\d+\s*;/, 'greyed-out invite preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
});
