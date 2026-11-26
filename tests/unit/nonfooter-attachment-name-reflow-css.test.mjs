/**
 * Non-footer attachment rows: let the filename ellipsize inside the card.
 *
 * `.attachment-name` already shrinks + ellipsizes inside the flex
 * `.attachment-footer` (image/video attachments). PDF, audio and text
 * attachments render the same `.attachment-name` inside `.pdf-info`,
 * `.audio-info` and `.text-preview-header`, which were plain block
 * containers. The flex declarations had no effect there, so a long unbroken
 * filename widened the row past the clipped `.attachment` card and its tail
 * was unreachable at ~320px (WCAG 1.4.10 Reflow).
 *
 * Fix: make those three row wrappers flex with `min-width: 0`, and keep the
 * download icon siblings from collapsing. Scalar CSS-text assertions only —
 * the stylesheet is read as text and rule bodies are compared as strings.
 * No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const MESSAGES_CSS = fileURLToPath(new URL('../../src/css/features/messages.css', import.meta.url));
const css = fs.readFileSync(MESSAGES_CSS, 'utf8');

/** Declaration body of a rule whose selector list contains `selector`. */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /(^|\})([^{}]+)\{([\s\S]*?)\}/gm;
    let match;
    while ((match = re.exec(plain)) !== null) {
        const selectors = match[2].split(',').map(s => s.trim());
        if (selectors.includes(selector)) return match[3];
    }
    assert.fail(`missing CSS rule containing selector: ${selector}`);
}

const ROWS = [
    '.attachment-pdf .pdf-info',
    '.attachment-audio .audio-info',
    '.attachment-text .text-preview-header',
];

test('non-footer attachment rows are flex so filenames can shrink', () => {
    for (const selector of ROWS) {
        const block = blockFor(selector);
        assert.match(block, /display:\s*flex\b/, `${selector} must be a flex row`);
        assert.match(
            block,
            /min-width:\s*0\b/,
            `${selector} must let the filename shrink below its min-content width`,
        );
        assert.doesNotMatch(
            block,
            /white-space:\s*nowrap\b/,
            `${selector} must not force nowrap on the whole row`,
        );
    }
});

test('download icon siblings keep their intrinsic size', () => {
    for (const selector of ['.attachment-pdf .pdf-download', '.attachment-text .text-download-btn']) {
        assert.match(blockFor(selector), /flex-shrink:\s*0\b/, `${selector} must not collapse`);
    }
});

test('already-fixed footer name rule and card clipping are preserved', () => {
    const name = blockFor('.attachment-name');
    assert.match(name, /flex:\s*1\b/, 'filename still flexes to fill the footer row');
    assert.match(name, /min-width:\s*0\b/, 'footer filename shrink rule stays');
    assert.match(name, /text-overflow:\s*ellipsis\b/, 'footer filename still ellipsizes');
    assert.match(blockFor('.attachment'), /overflow:\s*hidden\b/, 'card keeps clipping its contents');
    assert.match(blockFor('.attachment-footer'), /display:\s*flex\b/, 'footer row stays flex');
});
