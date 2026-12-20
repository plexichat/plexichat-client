/**
 * PDF preview dialog reflows at 200% zoom.
 *
 * The live dialog (js/modules/messages/message-ui-dialogs.js) mounts a
 * `.modal-content.modal-large` with a header, `.pdf-preview-body` and the
 * Download/Close action row. `.modal-content` caps at 90vh and scrolls as one
 * box, while `.pdf-preview-body` (and its iframe) pinned `min-height: 500px`.
 * At 200% browser zoom the CSS viewport is ~640px wide and ~360-540px tall,
 * so the body floor alone exceeds the 90vh frame: the actions were pushed
 * below the fold and the embedded iframe swallows pointer scrolling over
 * itself, so they could not be scrolled back into view. The scoped rules make
 * the frame a column, turn the body floor into a shrinkable flex basis and let
 * the iframe fill the body.
 *
 * Static CSS/markup text assertions only -- no DOM construction or deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/modals-deferred.css', import.meta.url)),
    'utf8',
);
const BASE_MODALS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/components/modals.css', import.meta.url)),
    'utf8',
);
const MARKUP = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/modules/messages/message-ui-dialogs.js', import.meta.url)),
    'utf8',
);
const plain = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
const basePlain = BASE_MODALS.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector, source = plain) {
    const marker = `${selector} {`;
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = source.indexOf('{', start);
    const close = source.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return source.slice(open + 1, close);
}

test('the live dialog really mounts a body and an iframe (non-vacuity)', () => {
    assert.match(MARKUP, /class="modal-content modal-large"/, 'dialog frame is emitted');
    assert.match(MARKUP, /class="pdf-preview-body"/, 'body wrapper is emitted');
    assert.match(MARKUP, /id="pdf-preview-iframe"/, 'iframe is emitted');
    assert.match(MARKUP, /id="pdf-download-btn"/, 'download action lives beside the body');
});

test('the frame is a 90vh scroll box and the body floors at 500px', () => {
    const frame = blockFor('.modal-content', basePlain);
    assert.match(frame, /max-height:\s*90vh\s*;/, 'dialog frame is capped to the viewport');
    assert.match(frame, /overflow-y:\s*auto\s*;/, 'frame scrolls as one box');

    const body = blockFor('.pdf-preview-body');
    assert.match(body, /min-height:\s*500px\s*;/, 'body pins a 500px floor');
    assert.match(
        blockFor('.pdf-preview-body iframe'),
        /min-height:\s*500px\s*;/,
        'iframe repeats the same floor',
    );
});

test('the scoped frame lays header, body and actions out as a column', () => {
    const frame = blockFor('#pdf-preview-modal .modal-content');
    assert.match(frame, /display:\s*flex\s*;/, 'frame becomes a flex container');
    assert.match(frame, /flex-direction:\s*column\s*;/, 'children stack vertically');
});

test('the body can shrink below its old floor so the actions stay visible', () => {
    const body = blockFor('#pdf-preview-modal .pdf-preview-body');
    assert.match(body, /flex:\s*0 1 500px\s*;/, 'the 500px floor becomes a shrinkable basis');
    assert.match(body, /min-height:\s*0\s*;/, 'automatic minimum size no longer blocks shrinking');
    assert.match(body, /display:\s*flex\s*;/, 'body is the iframe sizing context');
});

test('the iframe fills the body instead of adding its own floor', () => {
    const iframe = blockFor('#pdf-preview-modal .pdf-preview-body iframe');
    assert.match(iframe, /flex:\s*1 1 auto\s*;/, 'iframe absorbs the body box');
    assert.match(iframe, /min-height:\s*0\s*;/, 'iframe may shrink with the body');
    assert.match(iframe, /height:\s*auto\s*;/, 'stretch sizing replaces the fixed height');
});

test('the desktop preview keeps its 500px height and adds no colours', () => {
    const body = blockFor('#pdf-preview-modal .pdf-preview-body');
    assert.match(body, /500px/, 'the reviewed desktop height is preserved as the basis');
    assert.doesNotMatch(plain, /#pdf-preview-modal[^{]*\{[^}]*max-height/,
        'no second height cap is layered onto the frame');
    for (const selector of [
        '#pdf-preview-modal .modal-content',
        '#pdf-preview-modal .pdf-preview-body',
        '#pdf-preview-modal .pdf-preview-body iframe',
    ]) {
        assert.doesNotMatch(
            blockFor(selector),
            /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i,
            `${selector} must not introduce a colour`,
        );
    }
});
