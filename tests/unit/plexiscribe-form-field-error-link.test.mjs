import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const dialogs = await import('../../src/js/plexiscribe/prompt-dialogs.js');

function resetDom() {
    document.querySelectorAll('.pcx-dialog').forEach((el) => el.remove());
}

function activeForm() {
    return document.querySelector('.pcx-dialog.plexiscribe-form-dialog form');
}

function submit(form) {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

function describedBy(input) {
    return (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

test('failed validation flags the offending field, links the alert and moves focus', async () => {
    resetDom();
    const pending = dialogs.promptLink();
    const form = activeForm();
    const url = form.querySelector('[name="url"]');
    submit(form);

    const error = form.querySelector('.plexiscribe-form-error');
    assert.equal(error.getAttribute('role'), 'alert');
    assert.equal(url.getAttribute('aria-invalid'), 'true');
    assert.ok(describedBy(url).includes(error.id), 'error id is linked via aria-describedby');
    assert.ok(document.activeElement === url, 'focus moves to the offending field');
    assert.match(error.textContent, /enter a url/i);

    url.value = 'https://example.com';
    url.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(url.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
    assert.ok(!describedBy(url).includes(error.id), 'correction removes the error link');

    form.querySelector('[name="text"]').value = 'Example';
    submit(form);
    assert.deepEqual(await pending, { url: 'https://example.com', text: 'Example' });
});

test('out-of-range table column flags only that field and focuses it', async () => {
    resetDom();
    const pending = dialogs.promptTable();
    const form = activeForm();
    const cols = form.querySelector('[name="cols"]');
    const rows = form.querySelector('[name="rows"]');
    cols.value = '99';
    submit(form);

    const error = form.querySelector('.plexiscribe-form-error');
    assert.equal(cols.getAttribute('aria-invalid'), 'true');
    assert.equal(rows.hasAttribute('aria-invalid'), false, 'unrelated field stays clean');
    assert.ok(describedBy(cols).includes(error.id));
    assert.ok(document.activeElement === cols);

    cols.value = '4';
    submit(form);
    assert.deepEqual(await pending, { cols: 4, rows: 3 });
});
