/**
 * The PDF attachment icon must look clickable.
 *
 * `MessageRenderer.renderAttachment()` emits the PDF glyph as
 * `<div class="pdf-icon clickable-pdf" data-url=…>` and `messages.js` binds a
 * click handler that opens the PDF preview. The `clickable-pdf` state class
 * had no CSS rule anywhere in the tree, so the only clickable element in the
 * card had no pointer cursor and no hover feedback and read as a static icon.
 *
 * Scalar CSS-text assertions only; the stylesheet and sources are read as
 * text and rule bodies are compared as strings. No happy-dom DOM diffing.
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
    path.join(fileURLToPath(new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url))),
    'utf8',
);
const MESSAGES = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/js/messages.js', import.meta.url))),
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

test('PDF icon is emitted with the clickable-pdf state and a real click handler (non-vacuity)', () => {
    assert.match(RENDERER, /class="pdf-icon clickable-pdf"/, 'PDF icon must carry the clickable state class');
    assert.match(MESSAGES, /querySelectorAll\("\.clickable-pdf"\)/, 'a click handler must target that class');
    assert.match(MESSAGES, /openPdfPreview/, 'the handler must open the PDF preview');
});

test('clickable PDF icon has a pointer cursor and hover feedback', () => {
    const rule = ruleBody(CSS, '.attachment-pdf .clickable-pdf');
    assert.match(rule, /cursor:\s*pointer\s*;/, 'the clickable icon must show the pointer cursor');
    assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/, 'icon ink must come from a design token');
    assert.match(rule, /border-radius:\s*var\(--radius-sm\)\s*;/, 'hover surface must be rounded like the card');

    const hover = ruleBody(CSS, '.attachment-pdf .clickable-pdf:hover');
    assert.match(hover, /background:\s*var\(--bg-hover\)\s*;/, 'hover must give a visible surface cue');
    assert.match(hover, /color:\s*var\(--text-primary\)\s*;/, 'hover must raise the icon ink');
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
    assert.match(ruleBody(CSS, '.message-embed .embed-footer'), /font-size:\s*var\(--text-xs\)/, 'embed footer fix preserved');
    assert.match(ruleBody(CSS, '.message-embed.greyed-out'), /opacity:/, 'greyed-out invite fix preserved');
    assert.match(ruleBody(CSS, '.attachment-audio .audio-info audio'), /flex:\s*0 0 100%\s*;/, 'audio row fix preserved');
    assert.match(
        CSS,
        /\.attachment-pdf \.pdf-info[\s\S]{0,300}?\{\s*display:\s*flex\b/,
        'PDF filename row fix preserved',
    );
});
