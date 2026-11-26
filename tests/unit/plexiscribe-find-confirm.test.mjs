import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.NodeFilter = window.NodeFilter;

const { createFindReplace } = await import('../../src/js/plexiscribe/findreplace.js');
const { confirmReplaceAll } = await import('../../src/js/plexiscribe/find-confirm.js');

function setup() {
    document.body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.id = 'plexiscribe-modal-editor-wrap';
    const editor = document.createElement('div');
    editor.className = 'plexiscribe-editor';
    editor.textContent = 'foo bar foo baz foo';
    wrap.appendChild(editor);
    document.body.appendChild(wrap);
    const state = { editor: { element: editor } };
    const api = createFindReplace({
        MODAL_ID: 'plexiscribe-modal', state,
        $: (id) => document.getElementById(id),
        updateWordCount() {}, updateStatusBar() {},
    });
    return { api, editor };
}

function clickConfirm(label) {
    const dialog = document.querySelector('.plexiscribe-replace-confirm');
    assert.ok(dialog, 'confirmation dialog opened');
    const btn = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === label);
    assert.ok(btn, `button ${label} exists`);
    btn.click();
}

test('replace-all is cancelled when the user dismisses the confirmation', async () => {
    const { api, editor } = setup();
    assert.equal(api.highlightMatches('foo'), 3);
    const pending = api.requestReplaceAll('foo', 'qux');
    clickConfirm('Cancel');
    assert.equal(await pending, 0);
    assert.match(editor.textContent, /foo bar foo baz foo/);
});

test('replace-all applies only after explicit confirmation', async () => {
    const { api, editor } = setup();
    assert.equal(api.highlightMatches('foo'), 3);
    const pending = api.requestReplaceAll('foo', 'qux');
    clickConfirm('Replace 3');
    assert.equal(await pending, 3);
    assert.equal(editor.textContent, 'qux bar qux baz qux');
});

test('confirmReplaceAll resolves false on Escape (no explicit choice)', async () => {
    const pending = confirmReplaceAll(2, 'x');
    const dialog = document.querySelector('.plexiscribe-replace-confirm');
    assert.ok(dialog);
    dialog.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(await pending, false);
});
