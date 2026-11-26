/**
 * Embed footer metadata must read as secondary text.
 *
 * `MessageParser.renderGenericEmbed()` and `renderServerInviteEmbed()` emit
 * `<div class="embed-footer">…</div>` for an embed's footer string. That class
 * had no CSS rule anywhere: the footer inherited full-size `--text-primary`
 * body ink, identical to the description directly above it, so secondary
 * metadata (e.g. "Invited by …") could not be told apart from primary content.
 * Give it muted, smaller ink and a token top gap.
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

test('renderer actually emits an embed footer (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-footer"/, 'embeds must render .embed-footer for this rule to matter');
});

test('embed footer is de-emphasized with token ink, size and spacing', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-footer');
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'footer ink must be muted, not full-emphasis body ink');
    assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'footer must be smaller than body text via a token');
    assert.match(rule, /margin-top:\s*var\(--space-1\)\s*;/, 'footer spacing must come from a design token');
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
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
});
