/**
 * PDF attachment preview card: the icon must share a row with its
 * filename / metadata / download controls.
 *
 * `MessageRenderer.renderAttachment()` emits the 32px glyph in `.pdf-icon`
 * and the name/meta/download controls in `.pdf-info`, both inside
 * `.pdf-preview-card`. Neither the card nor the icon had a CSS rule in the
 * modular stylesheet, so as plain blocks the glyph sat orphaned above the
 * filename in a wide card, unlike the icon/name/download row used by the text
 * and audio attachments. The card must be a compact flex row with a fixed,
 * centred icon tile. Scalar CSS-text assertions only; no happy-dom DOM diffs.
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

test('renderer emits icon and info inside the PDF preview card (non-vacuity)', () => {
    assert.match(RENDERER, /class="pdf-preview-card"/, 'PDF attachments must render .pdf-preview-card');
    assert.match(RENDERER, /class="pdf-icon clickable-pdf"/, 'PDF card must render its icon tile');
    assert.match(RENDERER, /class="pdf-info"/, 'PDF card must render its info row');
});

test('PDF preview card arranges icon and info in one row', () => {
    const card = ruleBody(CSS, '.attachment-pdf .pdf-preview-card');
    assert.match(card, /display:\s*flex\s*;/, 'card must be a flex row');
    assert.match(card, /align-items:\s*center\s*;/, 'icon and info must be vertically centred');
    assert.match(card, /gap:\s*var\(--space-2\)\s*;/, 'row must use the 8px spacing token');
    assert.match(card, /min-width:\s*0\s*;/, 'row must be allowed to shrink inside the card');
    assert.doesNotMatch(
        card,
        /#[0-9a-f]{3,8}\b|oklch\(|rgb\(/i,
        'layout fix must not introduce a colour literal',
    );
});

test('PDF icon is a fixed, centred, non-shrinking tile', () => {
    const icon = ruleBody(CSS, '.attachment-pdf .pdf-icon');
    assert.match(icon, /flex:\s*0 0 auto\s*;/, 'icon tile must keep its intrinsic 32px size');
    assert.match(icon, /display:\s*flex\s*;/, 'tile must centre its glyph without inline baseline space');
});

test('already-fixed embed and attachment surfaces remain intact', () => {
    assert.match(ruleBody(CSS, '.attachment-pdf .clickable-pdf'), /cursor:\s*pointer\s*;/, 'PDF affordance preserved');
    assert.match(ruleBody(CSS, '.attachment-pdf .clickable-pdf:hover'), /background:\s*var\(--bg-hover\)\s*;/, 'PDF hover preserved');
    assert.match(ruleBody(CSS, '.attachment-name'), /min-width:\s*0\s*;/, 'name reflow preserved');
    assert.match(ruleBody(CSS, '.attachment'), /overflow:\s*hidden\s*/, 'card clipping preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-preview-container'), /display:\s*flex\s*;/, 'audio icon row preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio player wrap preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-field'), /flex-direction:\s*column\s*;/, 'embed field stack preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-body'), /overflow-wrap:\s*anywhere\s*;/, 'embed body wrap preserved');
    assert.match(ruleBody(CSS, '.message-embed .embed-actions'), /margin-top:\s*var\(--space-2\)\s*;/, 'embed actions preserved');
    assert.match(ruleBody(CSS, '.last-read-divider'), /display:\s*flex\s*;/, 'unread divider preserved');
});
