import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const {
    createDialog,
    openDialog,
    getActiveDialog,
    getDialogStack,
    closeActiveDialog,
    confirmWithInput,
} = await import('../../src/js/ui/dialog-stack.js');

function makeButton(label = 'Open') {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    document.body.appendChild(button);
    return button;
}

function keydown(key, options = {}) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...options,
    }));
}

function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

test('opening a dialog exposes accessible metadata and traps focus on the top dialog', () => {
    const trigger = makeButton();
    trigger.focus();
    const dialog = createDialog({ title: 'First', description: 'Details', content: 'Body' });
    dialog.open();

    assert.equal(dialog.element.getAttribute('role'), 'dialog');
    assert.equal(dialog.element.getAttribute('aria-modal'), 'true');
    assert.equal(dialog.element.getAttribute('aria-labelledby'), `${dialog.id}-title`);
    assert.equal(dialog.element.getAttribute('aria-describedby'), `${dialog.id}-description`);
    assert.equal(dialog.element.dataset.pcxDialogDepth, '1');
    assert.equal(getActiveDialog(), dialog);
    assert.equal(getDialogStack().length, 1);

    keydown('Escape');
    assert.equal(dialog.isOpen, false);
    assert.equal(getActiveDialog(), null);
    assert.equal(document.activeElement, trigger, 'focus returns to the opener');
});

test('nested dialogs stack: only the top reacts, ancestors are inert, focus restores down the stack', () => {
    const trigger = makeButton('Root trigger');
    trigger.focus();
    const parent = openDialog({ title: 'Parent' });
    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open child';
    parent.body.appendChild(opener);
    opener.focus();

    const child = openDialog({ title: 'Child' });

    assert.deepEqual(
        getDialogStack().map((d) => d.title || d.id),
        [parent.id, child.id],
    );
    assert.equal(parent.element.dataset.pcxDialogDepth, '1');
    assert.equal(child.element.dataset.pcxDialogDepth, '2');
    assert.equal(parent.element.getAttribute('inert'), '');
    assert.equal(parent.element.getAttribute('aria-hidden'), 'true');
    assert.equal(child.element.hasAttribute('inert'), false);
    assert.equal(child.element.getAttribute('aria-modal'), 'true');

    keydown('Escape');
    assert.equal(child.isOpen, false, 'Escape closes only the top dialog');
    assert.equal(parent.isOpen, true);
    assert.equal(parent.element.hasAttribute('inert'), false, 'ancestor is made interactive again');
    assert.equal(parent.element.hasAttribute('aria-hidden'), false);
    assert.equal(document.activeElement, opener, 'focus restored to the opener inside the parent');

    closeActiveDialog('done');
    assert.equal(parent.isOpen, false);
    assert.equal(document.activeElement, trigger);
});

test('closing a lower dialog unwinds its descendants and restores the original opener', () => {
    const trigger = makeButton();
    trigger.focus();
    const parent = openDialog({ title: 'Parent' });
    const child = openDialog({ title: 'Child' });
    const grandchild = openDialog({ title: 'Grandchild' });

    parent.close('parent-result');
    assert.equal(parent.isOpen, false);
    assert.equal(child.isOpen, false);
    assert.equal(grandchild.isOpen, false);
    assert.equal(getDialogStack().length, 0);
    assert.equal(document.activeElement, trigger);
});

test('focus restoration falls back to the nearest open dialog when the opener is gone', () => {
    makeButton();
    const parent = openDialog({ title: 'Parent' });
    const opener = document.createElement('button');
    parent.body.appendChild(opener);
    opener.focus();

    const child = openDialog({ title: 'Child' });
    opener.remove();
    child.close();

    assert.equal(parent.isOpen, true);
    assert.equal(parent.element.contains(document.activeElement), true,
        'focus lands back inside the still-open parent dialog');
});

test('confirmWithInput validates, transforms and resolves confirmed/cancelled results', async () => {
    const pending = confirmWithInput({
        title: 'Name this',
        required: true,
        validate: (value) => (value.length < 3 ? 'Too short' : null),
        transform: (value) => value.trim().toUpperCase(),
    });
    const dialog = pending.dialog;
    const input = dialog.body.querySelector('.pcx-dialog-input');
    const error = dialog.body.querySelector('.pcx-dialog-input-error');

    assert.equal(input.getAttribute('aria-describedby'), `${error.id} ${dialog.body.querySelector('span.pcx-sr-only').id}`);
    assert.equal(input.getAttribute('aria-required'), 'true');

    input.value = 'ab';
    dialog.body.querySelector('form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true }),
    );
    await flush();
    assert.equal(dialog.isOpen, true, 'invalid input keeps the dialog open');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.equal(error.textContent, 'Too short');

    input.value = '  ok  ';
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    assert.equal(input.hasAttribute('aria-invalid'), false, 'editing clears the error');

    dialog.body.querySelector('form').dispatchEvent(
        new window.Event('submit', { bubbles: true, cancelable: true }),
    );
    await flush();
    assert.deepEqual(await pending, { confirmed: true, value: 'OK' });

    const cancelled = confirmWithInput({ title: 'Again' });
    cancelled.dialog.footer.querySelector('.pcx-dialog-input-cancel').click();
    assert.deepEqual(await cancelled, { confirmed: false, value: null });
});
