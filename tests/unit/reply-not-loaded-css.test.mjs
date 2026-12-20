/**
 * Unloaded reply-reference fallback must read as an action, not a quote.
 *
 * `MessageRenderer.createMessageHTML()` emits a `.message-reply-ref` button for
 * a reply whose parent is outside the loaded window. Its only label is
 * `<span class="reply-preview reply-not-loaded">Click to load original message</span>`.
 * The shared `.reply-preview` rule renders it as small italic excerpt text —
 * identical to a real quoted message body — so the "click to load" action read
 * like static quoted content. Give the fallback distinct token accent ink and
 * drop the italic so it reads as a control.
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

test('renderer actually emits an unloaded reply fallback (non-vacuity)', () => {
    assert.match(RENDERER, /class="reply-preview reply-not-loaded"/, 'renderMessage must emit the fallback span for this rule to matter');
    assert.match(RENDERER, /Click to load original message/, 'fallback is the actionable "load original" label');
});

test('unloaded reply fallback reads as an actionable control', () => {
    const rule = ruleBody(CSS, '.reply-preview.reply-not-loaded');
    assert.match(rule, /color:\s*var\(--accent\)\s*;/, 'fallback ink must be the accent token, not muted quote ink');
    assert.match(rule, /font-style:\s*normal\s*;/, 'fallback must not be italic like a real quoted excerpt');
});

test('unloaded reply fallback fix introduces no hard-coded colours', () => {
    const rule = ruleBody(CSS, '.reply-preview.reply-not-loaded');
    assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/, 'ink must use a theme token');
});

test('already-fixed surfaces remain intact', () => {
    const card = ruleBody(CSS, '.message-embed');
    assert.match(card, /overflow:\s*hidden\b/, 'card clipping preserved');
    assert.match(ruleBody(CSS, '.embed-content'), /display:\s*flex\b/, 'thumbnail/body row stays flex');
    const body = ruleBody(CSS, '.message-embed .embed-body');
    assert.match(body, /min-width:\s*0\b/, 'embed-body wrap fix preserved');
    assert.match(body, /overflow-wrap:\s*anywhere\b/, 'embed-body wrap fix preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail'), /aspect-ratio:\s*1\b/, 'thumbnail square frame preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-thumbnail img'), /object-fit:\s*contain\b/, 'thumbnail fallback fix preserved');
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
    assert.match(ruleBody(CSS, '.message-embed-suppressed-note'), /color:\s*var\(--text-muted\)\s*;/, 'suppressed note fix preserved');
    // Reply link affordances this fix builds on.
    assert.match(ruleBody(CSS, '.message-reply-ref'), /border-(?:left|inline-start):\s*2px solid var\(--accent\)\s*;/, 'reply link accent bar preserved');
    assert.match(ruleBody(CSS, '.reply-preview'), /font-style:\s*italic\b/, 'real quote preview stays italic');
});
