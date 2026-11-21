// Regression: the PlexiScribe "Insert Image" dialog built its <figcaption>
// through the mutable `window.escapeHtml` bridge before parsing the fragment
// into the editor. A page script / DOM clobbering can replace that bridge with
// an identity function, turning a caption into live markup (event-handler
// injection). The dialog now uses the static escaper from ui/sanitize.js.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

// Clobber the bridge to identity. If any rendering path still reads it, the
// hostile caption below is parsed as HTML instead of staying inert text.
window.escapeHtml = (value) => String(value ?? '');

const editor = document.createElement('div');
editor.className = 'plexiscribe-editor';
document.body.appendChild(editor);

// Deterministic selection stub so replaceSelectionHtml actually parses and
// inserts the caption fragment (no reliance on happy-dom's Selection).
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

const { showInsertImage } = await import('../../src/js/plexiscribe/dialogs.js');

const HOSTILE = '<img src=x onerror="window.__pwned=1">Caption';

function insertWithCaption(caption) {
    editor.innerHTML = '';
    showInsertImage({ element: editor }, 'https://example.com/i.png', 'initial');
    document.getElementById('plexiscribe-image-url').value = 'https://example.com/i.png';
    document.getElementById('plexiscribe-image-caption').value = caption;
    document.getElementById('plexiscribe-image-insert').click();
}

test('image caption stays literal text when the escape bridge is clobbered', () => {
    assert.equal(typeof window.escapeHtml, 'function', 'bridge is present but hostile');

    insertWithCaption(HOSTILE);

    const figCaption = editor.querySelector('figcaption');
    assert.ok(figCaption, 'the figure caption was inserted');
    assert.equal(figCaption.querySelector('img'), null, 'no injected img inside the caption');
    assert.equal(figCaption.children.length, 0, 'caption has no child elements');
    assert.equal(editor.querySelectorAll('img').length, 1, 'only the intended image exists');
    assert.equal(figCaption.textContent, HOSTILE, 'hostile caption is preserved as literal text');
    assert.equal(editor.querySelectorAll('[onerror]').length, 0, 'no event-handler attributes');
    assert.equal(window.__pwned, undefined, 'no injected handler ran');
});

test('caption markup characters are still rendered verbatim, not as nodes', () => {
    const mixed = 'A & B <b>bold</b> "quoted"';
    insertWithCaption(mixed);

    const figCaption = editor.querySelector('figcaption');
    assert.ok(figCaption);
    assert.equal(figCaption.querySelector('b'), null, 'no injected <b> element');
    assert.equal(figCaption.children.length, 0);
    assert.equal(figCaption.textContent, mixed, 'all characters survive as text');
});
