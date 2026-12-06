/**
 * Regression: the PlexiScribe ribbon "Insert image" command built the inserted
 * <img> alt solely from the optional caption field. Inserting an image with no
 * caption (or a whitespace-only caption) produced <img alt=""> — an informative
 * document image with no accessible name. The sibling "Insert image" dialog
 * already falls back to "Document image"; the ribbon path must do the same.
 * Scalar attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;

const editor = document.createElement('div');
editor.className = 'plexiscribe-editor';
document.body.appendChild(editor);

const ribbon = document.createElement('div');
ribbon.className = 'plexiscribe-ribbon';
const insertBtn = document.createElement('button');
insertBtn.type = 'button';
insertBtn.setAttribute('data-action', 'insert-image');
ribbon.appendChild(insertBtn);
document.body.appendChild(ribbon);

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
});

const { wireRibbonActions } = await import('../../src/js/plexiscribe/toolbar/actions.js');
wireRibbonActions();

function flush() {
    return new Promise((resolve) => setImmediate(resolve));
}

async function insertImage(caption) {
    editor.innerHTML = '';
    insertBtn.click();
    const form = document.querySelector('.pcx-dialog.plexiscribe-form-dialog form');
    assert.ok(form, 'the insert-image form dialog was rendered');
    const urlInput = form.querySelector('[name="url"]');
    const captionInput = form.querySelector('[name="caption"]');
    assert.ok(urlInput, 'image URL field exists');
    assert.ok(captionInput, 'caption field exists');
    urlInput.value = 'https://example.com/i.png';
    captionInput.value = caption;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    await flush();
    const img = editor.querySelector('img');
    assert.ok(img, 'an <img> was inserted into the editor');
    return img;
}

test('ribbon-inserted image with no caption still exposes a non-empty alt', async () => {
    const img = await insertImage('');
    assert.equal(img.hasAttribute('alt'), true, 'the <img> must carry an alt attribute');
    assert.ok((img.getAttribute('alt') || '').trim().length > 0,
        'an informative document image must not have empty alt text');
});

test('whitespace-only caption falls back to a non-empty alt', async () => {
    const img = await insertImage('   ');
    assert.ok((img.getAttribute('alt') || '').trim().length > 0,
        'whitespace must not count as an accessible name');
});

test('an explicit caption is preserved verbatim as alt', async () => {
    const img = await insertImage('A red bicycle');
    assert.equal(img.getAttribute('alt'), 'A red bicycle');
});
