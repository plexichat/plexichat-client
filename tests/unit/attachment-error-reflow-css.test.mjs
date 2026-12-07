/**
 * Secure-media load error status - scalar CSS-text assertions only.
 *
 * `MessageParser._showMediaLoadError()` appends
 * `<div class="attachment-error" role="alert">Could not load … — <filename></div>`
 * inside the clipped `.attachment` card when a signed-media load fails. The
 * class had no CSS rule anywhere in the tree, so the alert inherited full-size
 * `--text-primary` body ink and sat flush against the card with no padding:
 * it read like ordinary message content rather than an error status. Give it
 * token-backed smaller error ink, a top gap and horizontal padding, and let a
 * long user-supplied filename wrap inside the card at ~320px (WCAG 1.4.10).
 * No other attachment surface is touched. Scalar / attribute assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/messages.css', import.meta.url),
    'utf8',
);
const PARSER = readFileSync(
    new URL('../../src/js/modules/messages/message-parser.js', import.meta.url),
    'utf8',
);

/** Declaration body of a single-selector rule, ignoring comments. */
function blockFor(selector) {
    const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule in features/messages.css`);
}

test('renderer actually emits an attachment error status (non-vacuity)', () => {
    assert.match(PARSER, /className\s*=\s*['"]attachment-error['"]/, '_showMediaLoadError must emit the styled class');
    assert.match(PARSER, /setAttribute\(['"]role['"],\s*['"]alert['"]\)/, 'the status must stay an accessible alert');
});

test('attachment error reads as a distinct error status', () => {
    const rule = blockFor('.attachment-error');
    assert.match(rule, /color:\s*var\(--danger\)\s*;/, 'error ink must be the danger theme token');
    assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'status must be smaller than body copy');
});

test('attachment error has token spacing and wraps long filenames', () => {
    const rule = blockFor('.attachment-error');
    assert.match(rule, /margin-top:\s*var\(--space-1\)\s*;/, 'token top gap separates the status from card content');
    assert.match(rule, /padding:\s*var\(--space-1\)\s+var\(--space-2\)\s*;/, 'token horizontal padding keeps text off the card edge');
    assert.match(rule, /overflow-wrap:\s*anywhere\s*;/, 'long user-supplied filenames must wrap inside the clipped card');
});

test('attachment error fix introduces no hard-coded colours', () => {
    const rule = blockFor('.attachment-error');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/, 'ink must use a theme token');
});

test('already-fixed surfaces remain intact', () => {
    assert.match(blockFor('.attachment'), /overflow:\s*hidden\b/, 'card clipping preserved');
    assert.match(blockFor('.attachment-name'), /min-width:\s*0\b/, 'attachment name reflow fix preserved');
    assert.match(blockFor('.attachment-pdf .pdf-info'), /display:\s*flex\b/, 'PDF info row fix preserved');
    assert.match(blockFor('.attachment-file .attachment-download'), /display:\s*flex\b/, 'generic file download row fix preserved');
    assert.match(blockFor('.attachment-text .text-preview-content'), /white-space:\s*pre-wrap\b/, 'text preview wrap fix preserved');
    assert.match(blockFor('.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio player wrap fix preserved');
    assert.match(blockFor('.reaction'), /white-space:\s*nowrap\s*;/, 'reaction pill nowrap fix preserved');
    assert.match(blockFor('.reply-preview.reply-not-loaded'), /font-style:\s*normal\s*;/, 'reply-not-loaded fix preserved');
});
