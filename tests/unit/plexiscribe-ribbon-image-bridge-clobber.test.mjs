// Regression: the PlexiScribe ribbon "Insert image" command built its
// accessibility `alt` attribute through the mutable `window.escapeHtml`
// bridge before handing the fragment to `createContextualFragment` (an
// innerHTML-equivalent sink). Another script or a DOM-clobbering gadget can
// replace that bridge with an identity function, so a hostile caption breaks
// out of `alt="<value>"` and injects live markup / event handlers. The command
// must use the statically imported escaper instead.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Node = window.Node;

// Simulate a page script that clobbers the writable escape bridges. Any sink
// that still reads them will receive the raw, unescaped value.
window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');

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

// Deterministic selection stub so replaceSelectionHtml parses and inserts the
// generated fragment into `editor` without relying on happy-dom's Selection.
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

const HOSTILE_CAPTION = 'x" onerror="window.__pwned=1';

function flush() {
    return new Promise((resolve) => setImmediate(resolve));
}

async function insertImage(caption) {
    editor.innerHTML = '';
    window.__pwned = undefined;

    // The click handler awaits promptImage(); the dialog is created
    // synchronously before that await, so it is in the DOM right away.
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
}

test('hostile caption stays literal alt text when the escape bridge is clobbered', async () => {
    assert.equal(typeof window.escapeHtml, 'function', 'bridge is present but hostile');

    await insertImage(HOSTILE_CAPTION);

    const images = editor.querySelectorAll('img');
    assert.equal(images.length, 1, 'exactly one image was inserted');
    const img = images[0];
    assert.equal(img.getAttribute('alt'), HOSTILE_CAPTION, 'caption is one literal alt value');
    assert.equal(img.getAttribute('onerror'), null, 'no injected onerror attribute');
    assert.equal(editor.querySelectorAll('[onerror]').length, 0, 'no event-handler attributes');
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
});

test('caption markup characters remain inert text, not live attributes', async () => {
    const mixed = 'A & B <b>bold</b> "quoted"';
    await insertImage(mixed);

    const img = editor.querySelector('img');
    assert.ok(img, 'image was inserted');
    assert.equal(img.getAttribute('alt'), mixed, 'all caption characters survive as alt text');
    assert.equal(img.querySelector('b'), null, 'no injected <b> element');
    assert.equal(editor.querySelectorAll('[onerror]').length, 0, 'no event-handler attributes');
});
