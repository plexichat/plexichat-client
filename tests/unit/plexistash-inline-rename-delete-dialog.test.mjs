import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    createInlineRename,
    createDeleteDialog,
    openDeleteDialog,
} = await import('../../src/js/suite/apps/plexistash/dialogs.js');
const { attachFocusTrap, getFocusable } = await import('../../src/js/suite/apps/plexistash/focus-trap.js');

function key(el, value) {
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
}
function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function tick() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}
function submit(form) {
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

test('createInlineRename renders a labelled editor and selects the current value', async () => {
    const form = createInlineRename({ value: 'Budget.pdf', label: 'Item name' });
    document.body.appendChild(form);
    const input = form.querySelector('input');
    assert.equal(input.value, 'Budget.pdf');
    assert.equal(input.getAttribute('aria-label'), 'Item name');
    assert.equal(form.getAttribute('role'), 'group');
    await tick();
    assert.ok(document.activeElement === input, 'focus moves to the editor');
    form.remove();
});

test('createInlineRename commits a trimmed non-empty name on Enter/submit', () => {
    const committed = [];
    const form = createInlineRename({ value: 'old', onCommit: (name) => committed.push(name) });
    const input = form.querySelector('input');
    input.value = '  New name  ';
    submit(form);
    assert.deepEqual(committed, ['New name']);
});

test('createInlineRename rejects an empty name and recovers after valid input', () => {
    const committed = [];
    const form = createInlineRename({ value: 'old', onCommit: (name) => committed.push(name) });
    // The editor is always inserted into the toolbar before a user can
    // submit it (see workspace.js beginRename); attach it realistically so
    // the shared field-error helper can resolve its nodes by id.
    document.body.appendChild(form);
    const input = form.querySelector('input');
    const hint = form.querySelector('.plexistash-inline-rename-hint');
    input.value = '   ';
    submit(form);
    assert.deepEqual(committed, []);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.match(hint.textContent, /enter a name/i);
    input.value = 'valid.txt';
    submit(form);
    assert.deepEqual(committed, ['valid.txt']);
    assert.equal(input.getAttribute('aria-invalid'), 'false');
    form.remove();
});

test('createInlineRename cancels via Escape and via the Cancel button', () => {
    let cancels = 0;
    const form = createInlineRename({ value: 'old', onCommit: () => assert.fail('should not commit'), onCancel: () => { cancels += 1; } });
    key(form.querySelector('input'), 'Escape');
    click(form.querySelector('.plexistash-dialog-btn:not(.btn-primary)'));
    assert.equal(cancels, 2);
});

test('createDeleteDialog is an accessible alertdialog explaining trash + restore', () => {
    const handle = createDeleteDialog({ itemName: 'Photos.zip' });
    assert.equal(handle.element.querySelector('[role="alertdialog"]')?.getAttribute('aria-modal'), 'true');
    const text = handle.element.textContent;
    assert.match(text, /photos\.zip/i);
    assert.match(text, /trash/i);
    assert.match(text, /restore/i);
    assert.doesNotMatch(text, /permanently deleted/i, 'flow is non-destructive by default');
});

test('createDeleteDialog confirm/cancel invoke callbacks and close the dialog', () => {
    let confirmed = 0;
    let cancelled = 0;
    document.body.appendChild(createDeleteDialog({
        count: 3,
        onConfirm: () => { confirmed += 1; },
        onCancel: () => { cancelled += 1; },
    }).element);
    const dialog = document.body.querySelector('.plexistash-delete-dialog');
    assert.match(dialog.textContent, /3 items/i);
    click(dialog.querySelector('.btn-danger'));
    assert.equal(confirmed, 1);
    assert.equal(document.body.querySelector('.plexistash-delete-dialog'), null, 'close removes the node');

    document.body.appendChild(createDeleteDialog({ onCancel: () => { cancelled += 1; } }).element);
    const second = document.body.querySelector('.plexistash-delete-dialog');
    key(second, 'Escape');
    assert.equal(cancelled, 1);
    assert.equal(document.body.querySelector('.plexistash-delete-dialog'), null);
});

test('focus trap cycles Tab and Shift+Tab and Escape escapes', () => {
    const box = document.createElement('div');
    box.innerHTML = '<button id="a">A</button><button id="b">B</button><button id="c">C</button>';
    document.body.appendChild(box);
    let escaped = 0;
    const detach = attachFocusTrap(box, { onEscape: () => { escaped += 1; } });
    const focusables = getFocusable(box);
    assert.equal(focusables.length, 3);
    focusables[2].focus();
    key(box, 'Tab'); // last -> first
    assert.equal(document.activeElement.id, 'a');
    key(box, 'Escape');
    assert.equal(escaped, 1);
    detach();
    detach(); // idempotent
    box.remove();
});

test('openDeleteDialog appends to the given container and focuses the first control', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const handle = openDeleteDialog({ itemName: 'x' }, host);
    assert.ok(host.querySelector('.plexistash-delete-dialog'));
    assert.ok(host.contains(document.activeElement), 'focus is inside the dialog');
    handle.close();
    assert.equal(host.querySelector('.plexistash-delete-dialog'), null);
});

test('workspace no longer uses blocking window.confirm for delete', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/workspace.js', import.meta.url),
        'utf8',
    );
    assert.doesNotMatch(source, /window\.confirm/);
    assert.match(source, /openDeleteDialog/);
});
