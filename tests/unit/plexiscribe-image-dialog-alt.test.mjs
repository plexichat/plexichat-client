/**
 * Regression: the PlexiScribe "Insert Image" dialog built the inserted <img>
 * alt directly from the caption field. Inserting an image with no caption
 * produced <img alt=""> inside a <figure> with no <figcaption>, leaving an
 * informative document image with no accessible name. Scalar attribute
 * assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const editor = document.createElement('div');
editor.className = 'plexiscribe-editor';
document.body.appendChild(editor);

const range = {
    createContextualFragment(html) {
        const tpl = document.createElement('template');
        tpl.innerHTML = String(html);
        return tpl.content;
    },
    deleteContents() {},
    insertNode(node) { editor.appendChild(node); },
    setStartAfter() {},
    collapse() {},
};
window.getSelection = () => ({
    rangeCount: 1,
    getRangeAt: () => range,
    removeAllRanges() {},
    addRange() {},
    collapse() {},
});

const { showInsertImage } = await import('../../src/js/plexiscribe/dialogs.js');

function insertAndGetImg(caption) {
    editor.innerHTML = '';
    showInsertImage({ element: editor }, 'https://example.com/i.png', caption);
    document.getElementById('plexiscribe-image-url').value = 'https://example.com/i.png';
    document.getElementById('plexiscribe-image-caption').value = caption;
    document.getElementById('plexiscribe-image-insert').click();
    return editor.querySelector('figure img');
}

test('image inserted with no caption still exposes a non-empty alt', () => {
    const img = insertAndGetImg('');
    assert.ok(img, 'the inserted figure contains an <img>');
    assert.equal(img.hasAttribute('alt'), true, 'the <img> must carry an alt attribute');
    assert.equal((img.getAttribute('alt') || '').trim().length > 0, true,
        'an informative document image must not have empty alt text');
});

test('whitespace-only caption still yields a non-empty alt', () => {
    const img = insertAndGetImg('   ');
    assert.ok(img, 'the inserted figure contains an <img>');
    assert.equal((img.getAttribute('alt') || '').trim().length > 0, true,
        'whitespace must not count as an accessible name');
});

test('an explicit caption is preserved as the image alt', () => {
    const img = insertAndGetImg('A red bicycle');
    assert.equal(img.getAttribute('alt'), 'A red bicycle');
});
