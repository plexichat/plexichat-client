import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPrompt } = await import('../../src/js/ui/prompt.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain */ }
});

function submitForm() {
    document.querySelector('.pcx-prompt-form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true })
    );
}

test('resolves with the entered value on submit', async () => {
    resetDom();
    const promise = showPrompt({ title: 'Name', value: 'Ada' });
    const input = document.querySelector('.pcx-prompt-input');
    assert.equal(input.value, 'Ada');
    assert.equal(document.activeElement, input, 'the field is focused on open');

    input.value = 'Grace';
    submitForm();
    assert.equal(await promise, 'Grace');
    assert.equal(document.body.contains(promise.dialog.element), false);
});

test('a validation rejection keeps the dialog open and flags the field', async () => {
    resetDom();
    let settled = false;
    const raw = showPrompt({
        title: 'Age',
        validate: (value) => (/^\d+$/.test(value) ? null : 'Numbers only'),
    });
    const promise = raw.then((value) => { settled = true; return value; });
    promise.dialog = raw.dialog;

    const input = document.querySelector('.pcx-prompt-input');
    const errorEl = document.querySelector('.pcx-prompt-error');
    input.value = 'abc';
    submitForm();
    await flush();

    assert.equal(settled, false, 'invalid input must not resolve the prompt');
    assert.equal(promise.dialog.isOpen, true);
    assert.equal(errorEl.textContent, 'Numbers only');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(document.activeElement, input);

    input.value = '42';
    submitForm();
    assert.equal(await promise, '42');
    assert.equal(errorEl.textContent, '');
});

test('async validation and thrown validation errors are reported', async () => {
    resetDom();
    const promise = showPrompt({
        title: 'Handle',
        validate: async (value) => {
            if (value === 'taken') return 'Already taken';
            if (value === 'boom') throw new Error('Service unavailable');
            return null;
        },
    });

    const input = document.querySelector('.pcx-prompt-input');
    input.value = 'taken';
    submitForm();
    await flush();
    assert.equal(document.querySelector('.pcx-prompt-error').textContent, 'Already taken');

    input.value = 'boom';
    submitForm();
    await flush();
    assert.equal(document.querySelector('.pcx-prompt-error').textContent, 'Service unavailable');

    input.value = 'free';
    submitForm();
    assert.equal(await promise, 'free');
});

test('Cancel and Escape resolve null', async () => {
    resetDom();
    const cancelled = showPrompt({ title: 'One' });
    document.querySelector('.pcx-prompt-cancel').click();
    assert.equal(await cancelled, null);

    resetDom();
    const escaped = showPrompt({ title: 'Two' });
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(await escaped, null);
});

test('Enter submits through the field, and listeners are removed on close', async () => {
    resetDom();
    let validateCalls = 0;
    const promise = showPrompt({
        title: 'Code',
        validate: (value) => { validateCalls += 1; return value ? null : 'Required'; },
    });
    const form = document.querySelector('.pcx-prompt-form');
    const input = document.querySelector('.pcx-prompt-input');
    input.value = 'ok';
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(await promise, 'ok');
    assert.equal(validateCalls, 1);

    // The detached form no longer has a submit listener.
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    assert.equal(validateCalls, 1);
});
