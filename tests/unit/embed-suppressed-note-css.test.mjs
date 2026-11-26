/**
 * Embed-suppressed system note must read as secondary status text.
 *
 * `MessageRenderer.renderMessage()` emits
 * `<div class="message-embed-suppressed-note">Embeds suppressed</div>` when the
 * server sets `metadata.embeds_suppressed`. That class had no CSS rule anywhere:
 * the note inherited full body-size `--text-primary` ink and sat flush under
 * the message text, so a server-side moderation status read exactly like
 * user-authored content. Give it muted, smaller ink and a token top gap.
 *
 * Scalar CSS-text + source-text assertions only; no happy-dom DOM diffing.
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
const RENDERER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)),
    'utf8',
);

/** Declaration body of a rule whose selector list contains `selector` exactly.
 *  Handles comma-grouped selectors such as `.pdf-info, .audio-info, …`. */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule in features/messages.css`);
}

test('renderer actually emits an embed-suppressed note (non-vacuity)', () => {
    assert.match(RENDERER, /class="message-embed-suppressed-note"/, 'renderMessage must emit the note for this rule to matter');
    assert.match(RENDERER, /metadata\?\.embeds_suppressed/, 'note is gated on the server suppression flag');
});

test('embed-suppressed note is de-emphasized with token ink, size and spacing', () => {
    const rule = ruleBody(CSS, '.message-embed-suppressed-note');
    assert.match(rule, /color:\s*var\(--text-muted\)\s*;/, 'note ink must be muted, not full-emphasis body ink');
    assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'note must be smaller than body text via a token');
    assert.match(rule, /margin-top:\s*var\(--space-1\)\s*;/, 'note spacing must come from a design token');
});

test('embed-suppressed note fix introduces no hard-coded colours', () => {
    const rule = ruleBody(CSS, '.message-embed-suppressed-note');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/, 'ink must use a theme token');
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    const card = ruleBody(CSS, '.message-embed');
    assert.match(card, /overflow:\s*hidden\b/, 'card clipping preserved');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'embed-body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'embed-body wrap fix preserved');
    const thumb = ruleBody(CSS, '.message-embed .embed-thumbnail');
    assert.match(thumb, /aspect-ratio:\s*1\b/, 'thumbnail square frame preserved');
    assert.match(thumb, /align-self:\s*flex-start\b/, 'thumbnail alignment fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail img'), /object-fit:\s*contain\b/, 'thumbnail fallback fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail-fallback'), /justify-content:\s*center\b/, 'fallback centering fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-image img'), /max-width:\s*100%\s*;/, 'generic embed image fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-poster'), /min-width:\s*0\b/, 'video poster fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-video-badge'), /position:\s*absolute\b/, 'video badge fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\b/, 'embed field stack fix preserved');
    assert.match(ruleBody(CSS, '.message-embed.greyed-out'), /opacity:\s*0?\.\d+\s*;/, 'greyed-out invite fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /color:\s*var\(--text-muted\)\s*;/, 'embed footer fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-title'), /font-weight:\s*var\(--weight-semibold\)\s*;/, 'embed title fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-actions'), /margin-top:\s*var\(--space-2\)\s*;/, 'embed actions fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-description'), /white-space:\s*pre-line\b/, 'description line-break fix preserved');
    assert.match(ruleBody(CSS, '.attachment-name'), /min-width:\s*0\b/, 'attachment name reflow fix preserved');
    assert.match(ruleBody(CSS, '.attachment-pdf .pdf-info'), /display:\s*flex\b/, 'PDF info row fix preserved');
    assert.match(ruleBody(CSS, '.attachment-file .attachment-download'), /display:\s*flex\b/, 'generic file download row fix preserved');
    assert.match(ruleBody(CSS, '.attachment-text .text-preview-content'), /white-space:\s*pre-wrap\b/, 'text preview wrap fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio player wrap fix preserved');
    assert.match(ruleBody(CSS, '.attachment-pdf .clickable-pdf'), /cursor:\s*pointer\b/, 'PDF click affordance preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-preview-container'), /display:\s*flex\b/, 'audio icon row fix preserved');
});
