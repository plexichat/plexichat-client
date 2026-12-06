// A11y regression: the PDF attachment preview tile is a bare <div> whose only
// interaction was a click handler opening the PDF preview. Keyboard and
// screen-reader users could not reach it. The tile is now a labelled button tab
// stop; Enter/Space run through the same openPdfPreview path as a pointer
// click. The shared openModal/closeModal stack restores focus to the tile when
// the preview dialog closes. Scalar/attribute assertions only - no DOM diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const RENDERER = new URL('../../src/js/modules/messages/message-renderer.js', import.meta.url);
const MESSAGES = new URL('../../src/js/messages.js', import.meta.url);
const MODAL = new URL('../../src/js/ui/modal.js', import.meta.url);

test('PDF preview tile is a labelled, keyboard-focusable button', async () => {
    const renderer = await readFile(RENDERER, 'utf8');
    const line = renderer.split('\n').find(l => l.includes('class="pdf-icon clickable-pdf"'));
    assert.ok(line, 'the clickable PDF tile is rendered');
    assert.ok(line.includes('role="button"'), 'button semantics exposed');
    assert.ok(line.includes('tabindex="0"'), 'tile is in the Tab order');
    assert.ok(
        line.includes('aria-label="${escapeAttribute(attachmentPdfPreviewLabel(filename))}"'),
        'tile has an escaped accessible name',
    );
    assert.match(renderer, /function attachmentPdfPreviewLabel\(filename\)/, 'label helper exists');
    assert.match(renderer, /Preview PDF: \$\{name\}/, 'name identifies the PDF action');
});

test('Enter/Space and click share one PDF preview activation path', async () => {
    const messages = await readFile(MESSAGES, 'utf8');
    const start = messages.indexOf('element.querySelectorAll(".clickable-pdf")');
    assert.ok(start >= 0, 'PDF tile wiring block is present');
    const end = messages.indexOf('element.querySelector(".message-reply-ref")', start);
    assert.ok(end > start, 'PDF tile wiring block is bounded');
    const block = messages.slice(start, end);
    assert.ok(block.includes('const openPreview = (e) => {'), 'one shared activation path');
    assert.ok(block.includes('addEventListener("click", openPreview)'), 'pointer uses shared path');
    assert.match(block, /addEventListener\(\s*["']keydown["']/, 'keydown handled');
    assert.ok(block.includes('e.key !== "Enter" && e.key !== " "'), 'Enter and Space accepted');
    assert.ok(block.includes('e.preventDefault()'), 'default Space scroll suppressed');
    assert.ok(block.includes('openPreview(e)'), 'key path uses shared path');
    assert.ok(
        block.includes('window.openPdfPreview(card.dataset.url, card.dataset.filename)'),
        'key path opens the same state as the pointer path',
    );
});

test('shared modal stack restores focus to the PDF tile on dismiss', async () => {
    const modal = await readFile(MODAL, 'utf8');
    assert.ok(
        modal.includes('modal._previouslyFocused = document.activeElement'),
        'focused opener recorded when the preview opens',
    );
    assert.ok(modal.includes('previous.focus()'), 'focus restored when the preview closes');
});
