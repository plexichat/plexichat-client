import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const dialogs = await import('../../src/js/plexiscribe/prompt-dialogs.js');

function activeForm() {
    return document.querySelector('.pcx-dialog.plexiscribe-form-dialog form');
}

function setField(form, name, value) {
    const input = form.querySelector(`[name="${name}"]`);
    assert.ok(input, `field ${name} exists`);
    input.value = value;
}

function submit(form) {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

function resetDom() {
    document.querySelectorAll('.pcx-dialog').forEach((el) => el.remove());
}

test('promptLink resolves with a validated URL and display text', async () => {
    resetDom();
    const pending = dialogs.promptLink();
    const form = activeForm();
    assert.ok(form, 'a real dialog form was rendered');
    assert.equal(document.querySelector('.pcx-dialog').getAttribute('role'), 'dialog');
    assert.ok(document.querySelector('.plexiscribe-form-label'));

    setField(form, 'url', 'https://example.com/page');
    setField(form, 'text', 'Example');
    submit(form);

    assert.deepEqual(await pending, { url: 'https://example.com/page', text: 'Example' });
    assert.equal(activeForm(), null, 'dialog is removed after confirming');
});

test('promptLink rejects scriptable protocols inline and stays open', async () => {
    resetDom();
    const pending = dialogs.promptLink();
    const form = activeForm();
    setField(form, 'url', 'javascript:alert(1)');
    submit(form);

    assert.ok(activeForm(), 'invalid input keeps the dialog open');
    assert.match(document.querySelector('.plexiscribe-form-error').textContent, /http, https, mailto/);

    setField(form, 'url', '/relative/path');
    submit(form);
    assert.deepEqual(await pending, { url: '/relative/path', text: '' });
});

test('promptTable parses numeric rows and columns', async () => {
    resetDom();
    const pending = dialogs.promptTable();
    const form = activeForm();
    setField(form, 'cols', '5');
    setField(form, 'rows', '8');
    submit(form);
    assert.deepEqual(await pending, { cols: 5, rows: 8 });
});

test('promptTable clamps/validates out-of-range numbers', async () => {
    resetDom();
    const pending = dialogs.promptTable();
    const form = activeForm();
    setField(form, 'cols', '99');
    submit(form);
    assert.ok(activeForm(), 'out of range value keeps dialog open');
    assert.match(document.querySelector('.plexiscribe-form-error').textContent, /between 1 and 12/);
    setField(form, 'cols', '4');
    submit(form);
    assert.deepEqual(await pending, { cols: 4, rows: 3 });
});

test('Cancel and Escape resolve null', async () => {
    resetDom();
    const cancelled = dialogs.promptPasteText();
    activeForm().querySelector('.plexiscribe-form-actions button').click();
    assert.equal(await cancelled, null);

    const escaped = dialogs.promptMargins(20);
    assert.ok(activeForm());
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(await escaped, null);
    assert.equal(activeForm(), null);
});

test('promptPasteText and promptMargins return validated values', async () => {
    resetDom();
    const pasted = dialogs.promptPasteText();
    setField(activeForm(), 'text', 'line one\nline two');
    submit(activeForm());
    assert.equal(await pasted, 'line one\nline two');

    const margins = dialogs.promptMargins(20);
    setField(activeForm(), 'margins', '35');
    submit(activeForm());
    assert.equal(await margins, 35);
});

test('no window.prompt remains in the ribbon actions module', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../src/js/plexiscribe/toolbar/actions.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bwindow\.prompt\b|\bprompt\(/);
});
