/**
 * Message audio attachments: the icon tile and download control must share a
 * row with the player, not be scattered down the card.
 *
 * `MessageRenderer.renderAttachment()` emits `.audio-preview-container` holding
 * an `.audio-icon` tile, an `.audio-info` block and a trailing
 * `.attachment-download-btn`. Neither the container nor the icon had a CSS rule
 * in the modular stylesheet (they only lived in the removed legacy
 * stylesheet), so as plain blocks the 32px music-note SVG sat orphaned above
 * the filename and the download link fell below the player, unlike the
 * icon/name/download header row the text attachment uses. Give the container a
 * compact flex row and the icon a fixed, centred accent tile. The filename
 * reflow and player-wrap fixes are untouched.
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
const RENDERER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)),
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

test('renderer emits an audio icon tile and download control (non-vacuity)', () => {
    assert.match(RENDERER, /class="audio-preview-container"/, 'audio attachments must render .audio-preview-container');
    assert.match(RENDERER, /class="audio-icon"/, 'audio attachments must render .audio-icon');
    assert.match(RENDERER, /class="attachment-download-btn"/, 'audio attachments must render a download control');
});

test('audio preview container arranges icon, info and download in one row', () => {
    const rule = ruleBody(CSS, '.attachment-audio .audio-preview-container');
    assert.match(rule, /display:\s*flex\s*;/, 'container must be a flex row');
    assert.match(rule, /align-items:\s*center\s*;/, 'icon and info must be vertically centred');
    assert.match(rule, /gap:\s*var\(--space-2\)\s*;/, 'row must use the 8px spacing token');
    assert.match(rule, /min-width:\s*0\s*;/, 'row must be allowed to shrink inside the card');
    assert.doesNotMatch(
        rule,
        /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i,
        'layout fix must not introduce a colour literal',
    );
});

test('audio icon is a fixed, centred, non-shrinking tile', () => {
    const rule = ruleBody(CSS, '.attachment-audio .audio-icon');
    assert.match(rule, /flex:\s*0 0 auto\s*;/, 'icon tile must keep its intrinsic size');
    assert.match(rule, /width:\s*var\(--space-12\)\s*;/, '48px token width');
    assert.match(rule, /height:\s*var\(--space-12\)\s*;/, '48px token height');
    assert.match(rule, /display:\s*flex\s*;/, 'tile must centre its glyph');
    assert.match(rule, /justify-content:\s*center\s*;/, 'glyph centred horizontally');
    assert.match(rule, /align-items:\s*center\s*;/, 'glyph centred vertically');
});

test('already-fixed audio, attachment and embed surfaces remain intact', () => {
    // The filename shrink floor lives in the grouped rule shared with the PDF
    // and text rows, not in the later wrap-only `.audio-info` rule.
    const plainCss = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const shared = plainCss.match(
        /\.attachment-pdf \.pdf-info,\s*\.attachment-audio \.audio-info,\s*\.attachment-text \.text-preview-header\s*\{([\s\S]*?)\}/,
    );
    assert.ok(shared, 'shared flex row rule preserved');
    assert.match(shared[1], /display:\s*flex\s*/, 'row stays flex');
    assert.match(shared[1], /min-width:\s*0\s*/, 'filename row shrink floor preserved');
    const info = ruleBody(CSS, '.attachment-audio .audio-info');
    assert.match(info, /flex-wrap:\s*wrap\s*;/, 'player wrap fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'player row preserved');
    assert.match(ruleBody(CSS, '.attachment-name'), /min-width:\s*0\s*/, 'name reflow preserved');
    assert.match(ruleBody(CSS, '.attachment'), /overflow:\s*hidden\s*/, 'card clipping preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-actions'), /margin-top:\s*var\(--space-2\)\s*;/, 'invite actions spacing preserved');
    assert.match(ruleBody(CSS, '.attachment-pdf .clickable-pdf'), /cursor:\s*pointer\s*;/, 'PDF affordance preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /overflow-wrap:\s*anywhere\s*/, 'embed body wrap preserved');
    assert.match(ruleBody(CSS, '.last-read-divider'), /display:\s*flex\s*/, 'unread divider preserved');
});
