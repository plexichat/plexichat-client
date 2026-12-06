/**
 * Embed titles must read as the card headline, not as body copy.
 *
 * `MessageParser.renderGenericEmbed()` and `renderServerInviteEmbed()` emit
 * `<div class="embed-header"><span class="embed-title">…</span></div>` for an
 * embed's headline. Neither `.embed-title` nor `.embed-header` had a CSS rule:
 * the title inherited the same body-size, normal-weight `--text-primary` ink
 * as the `.embed-description` directly below it, so a link-preview headline
 * could not be told apart from its own description and the card's hierarchy
 * collapsed. Give it semibold weight and explicit primary ink.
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

test('renderer actually emits an embed title (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-title"/, 'embeds must render .embed-title for this rule to matter');
});

test('embed title is emphasized as the card headline', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-title');
    assert.match(rule, /font-weight:\s*var\(--weight-semibold\)\s*;/, 'title must be semibold, not normal body weight');
    assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'title must use full-emphasis primary ink');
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
    assert.match(ruleBody(CSS, '.message-embed .embed-image img'), /max-width:\s*100%\s*;/, 'generic embed image fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.message-embed.greyed-out'), /opacity:\s*0?\.\d+\s*;/, 'greyed-out invite fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /color:\s*var\(--text-muted\)\s*;/, 'footer de-emphasis fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
});
