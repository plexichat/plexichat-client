/**
 * Message attachment download control: the icon-only download link in the
 * image/video/audio attachment footer must be a themed, centred icon control.
 *
 * `MessageRenderer.renderAttachment()` emits `<a class="attachment-download-btn">`
 * wrapping only a 16x16 SVG in the `.attachment-footer` row, beside
 * `.attachment-name` and (for video/audio) `.attachment-transcript-btn`. That
 * class had no rule anywhere in the committed cascade: as a bare inline anchor
 * it inherited the global link ink (`--accent-ink`, underline on hover) instead
 * of the muted icon styling of its sibling transcript control, its inline SVG
 * sat on the text baseline rather than centred, and it had no flex floor so a
 * long filename could squeeze it. Give it the same token-backed, non-shrinking
 * centred icon-control treatment as `.attachment-transcript-btn`.
 *
 * Scalar CSS/JS text assertions only; no happy-dom DOM construction or diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url)),
    'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const RENDERER = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url)),
    'utf8',
);

/** Declaration body of the first rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
    const start = CSS.indexOf(needle);
    assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
    const open = CSS.indexOf('{', start);
    const close = CSS.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
    return CSS.slice(open + 1, close);
}

test('renderer emits the download control in image, video and audio footers (non-vacuity)', () => {
    const hits = RENDERER.match(/class="attachment-download-btn"/g) || [];
    assert.equal(hits.length, 3, 'download control must be emitted in three media footer branches');
    assert.match(CSS, /\.attachment-download-btn\s*\{/, 'the emitted class must have a CSS rule');
});

test('download control is a token-backed, centred, non-shrinking icon control', () => {
    const rule = blockStartingWith('.attachment-download-btn');
    assert.match(rule, /display:\s*inline-flex\s*;/, 'anchor must lay out its SVG as a flex icon');
    assert.match(rule, /align-items:\s*center\s*;/, 'icon centred vertically');
    assert.match(rule, /justify-content:\s*center\s*;/, 'icon centred horizontally');
    assert.match(rule, /flex:\s*0 0 auto\s*;/, 'control keeps its intrinsic size beside a long filename');
    assert.match(rule, /min-width:\s*24px\s*;/, '24px minimum target width');
    assert.match(rule, /min-height:\s*24px\s*;/, '24px minimum target height');
    assert.match(rule, /border-radius:\s*var\(--radius-sm\)\s*;/, 'token-backed radius');
    assert.match(rule, /background:\s*transparent\s*;/, 'no filled plate');
    assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/, 'muted themed icon ink');
    assert.match(rule, /text-decoration:\s*none\s*;/, 'no link underline on the icon-only control');
    assert.match(rule, /cursor:\s*pointer\s*;/, 'clickable affordance');
});

test('download control has a themed hover/focus affordance and no colour literals', () => {
    const hover = blockStartingWith('.attachment-download-btn:hover');
    assert.match(hover, /color:\s*var\(--text-primary\)\s*;/, 'themed hover ink');
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/, 'themed hover plate');
    const base = blockStartingWith('.attachment-download-btn');
    assert.doesNotMatch(
        base + hover,
        /#[0-9a-fA-F]{3,8}\b|oklch\(|rgb\(/i,
        'icon control stays theme-aware',
    );
});

test('sibling attachment surfaces remain intact', () => {
    const transcript = blockStartingWith('.attachment-transcript-btn');
    assert.match(transcript, /color:\s*var\(--text-secondary\)\s*;/, 'transcript button ink preserved');
    assert.match(blockStartingWith('.attachment-footer'), /display:\s*flex\s*;/, 'footer row preserved');
    assert.match(
        blockStartingWith('.attachment-pdf .pdf-info'),
        /min-width:\s*0\s*/,
        'filename shrink floor preserved',
    );
    assert.match(blockStartingWith('.attachment-file .attachment-download'), /display:\s*flex\s*;/, 'file download preserved');
});
