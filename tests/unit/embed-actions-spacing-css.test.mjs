/**
 * Server-invite embeds must give their action row room below the field above.
 *
 * `MessageParser.renderServerInviteEmbed()` emits the Join Server / Already
 * Joined / You sent this button inside a bare `<div class="embed-actions">`.
 * `.embed-body` is a plain block with no gap between its children, and
 * `.embed-actions` had no CSS rule anywhere in the tree, so the button sat
 * flush against the `Members` field value directly above it. Give the row a
 * token top gap so the action reads as a separate step. No button styling,
 * field stacking, thumbnail, or other embed surface is changed.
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

test('renderer emits an embed actions row with a real button (non-vacuity)', () => {
    assert.match(PARSER, /class="embed-actions"/, 'invite embeds must render .embed-actions');
    assert.match(PARSER, /<div class="embed-actions">\$\{actionButton\}<\/div>/, 'the row must hold the action button');
});

test('embed action row is separated from the field above it', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-actions');
    assert.match(rule, /margin-top:\s*var\(--space-2\)\s*;/, 'button row must use the 8px spacing token');
    assert.doesNotMatch(
        rule,
        /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i,
        'spacing fix must not introduce a colour literal',
    );
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.message-embed'), /overflow:\s*hidden\b/, 'card clipping preserved');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row preserved');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail frame preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail-fallback'), /justify-content:\s*center\b/, 'fallback centering preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-image img'), /max-width:\s*100%\s*;/, 'generic image fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'field stack preserved');
    assert.match(ruleBody(CSS, '.message-embed.greyed-out'), /opacity:/, 'greyed-out invite preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /color:\s*var\(--text-muted\)\s*;/, 'footer de-emphasis preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-title'), /font-weight:\s*var\(--weight-semibold\)\s*;/, 'title emphasis preserved');
    assert.match(ruleBody(CSS, '.attachment-pdf .clickable-pdf'), /cursor:\s*pointer\s*;/, 'PDF affordance preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio player row preserved');
    assert.match(ruleBody(CSS, '.attachment-file .attachment-download'), /display:\s*flex\b/, 'generic file row preserved');
    assert.match(ruleBody(CSS, '.attachment-text .text-preview-content'), /white-space:\s*pre-wrap\b/, 'text preview wrap preserved');
    assert.match(ruleBody(CSS, '.attachment-actions-overlay'), /position:\s*absolute\b/, 'report overlay preserved');
    assert.match(ruleBody(CSS, '.attachment-name'), /min-width:\s*0\b/, 'attachment name reflow preserved');
    assert.match(ruleBody(CSS, '.attachment-footer'), /display:\s*flex\b/, 'attachment footer preserved');
    assert.match(ruleBody(CSS, '.attachment-preview-item .file-size'), /color:\s*white\s*;/, 'file size hint preserved');
    assert.match(ruleBody(CSS, '.last-read-divider'), /display:\s*flex\b/, 'unread divider preserved');
});
