/**
 * Embed descriptions must keep the author's line breaks.
 *
 * `MessageParser.renderGenericEmbed()` / `renderServerInviteEmbed()` escape a
 * description verbatim into `<div class="embed-description">…</div>`; the
 * client's `escapeHtml()` only escapes HTML metacharacters, so a newline from a
 * multi-line embed description reaches the DOM intact. `.embed-description`
 * had no CSS rule anywhere in the tree, so the UA default `white-space: normal`
 * collapsed every newline to a space and "Line 1\nLine 2\nLine 3" rendered as a
 * single run-on paragraph. Preserve the breaks with `white-space: pre-line`;
 * wrapping still works because `.embed-body` passes `overflow-wrap: anywhere`
 * down to the description. No other embed surface is touched.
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

test('embeds emit a description with verbatim escaped text (non-vacuity)', () => {
    assert.match(
        PARSER,
        /embed\.description \? escapeHtml\(embed\.description\)/,
        'description must be escaped but otherwise left verbatim',
    );
    assert.match(
        PARSER,
        /<div class="embed-description">\$\{description\}<\/div>/,
        'the escaped description is emitted into .embed-description',
    );
    assert.doesNotMatch(
        PARSER,
        /embed-description[\s\S]{0,80}<br\s*\/?>/i,
        'the renderer must not already inject <br> for line breaks',
    );
});

test('embed description preserves author line breaks', () => {
    const rule = ruleBody(CSS, '.message-embed .embed-description');
    assert.match(
        rule,
        /white-space:\s*pre-line\s*;/,
        'newlines must be preserved without disabling wrapping',
    );
    assert.doesNotMatch(
        rule,
        /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i,
        'line-break fix must not introduce a colour literal',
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
    assert.match(ruleBody(CSS, '.message-embed .embed-actions'), /margin-top:\s*var\(--space-2\)\s*;/, 'actions spacing preserved');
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
