import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showConfirm } = await import('../../src/js/ui/confirm.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain */ }
});

test('resolves true on Confirm', async () => {
    resetDom();
    const promise = showConfirm({ title: 'Delete?', message: 'This cannot be undone.' });
    assert.match(document.querySelector('.pcx-confirm-message').textContent, /cannot be undone/);
    assert.ok(document.activeElement === document.querySelector('.pcx-confirm-accept'));

    document.querySelector('.pcx-confirm-accept').click();
    assert.equal(await promise, true);
    assert.equal(document.querySelector('.pcx-confirm'), null, 'dialog removed from DOM');
});

test('resolves false on Cancel and on Escape', async () => {
    resetDom();
    const cancelled = showConfirm({ title: 'Question' });
    document.querySelector('.pcx-confirm-cancel').click();
    assert.equal(await cancelled, false);

    resetDom();
    const escaped = showConfirm({ title: 'Question' });
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(await escaped, false);
});

test('resolves false on backdrop click', async () => {
    resetDom();
    const promise = showConfirm({ title: 'Backdrop' });
    promise.dialog.backdrop.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(await promise, false);
});

test('destructive variant uses danger styling and focuses Cancel', async () => {
    resetDom();
    const promise = showConfirm({
        title: 'Delete everything',
        confirmLabel: 'Delete',
        destructive: true,
    });
    const accept = document.querySelector('.pcx-confirm-accept');
    const cancel = document.querySelector('.pcx-confirm-cancel');

    assert.equal(promise.dialog.element.classList.contains('pcx-dialog--destructive'), true);
    assert.equal(accept.classList.contains('btn-danger'), true);
    assert.equal(accept.getAttribute('data-destructive'), 'true');
    assert.ok(document.activeElement === cancel, 'the safe action holds initial focus');

    cancel.click();
    assert.equal(await promise, false);
});

test('destructive variant ignores focusConfirm and still focuses Cancel', async () => {
    resetDom();
    // The channel/role delete pattern: destructive + focusConfirm:true.
    // Enter must not be able to trigger the irreversible action by default.
    const promise = showConfirm({
        title: 'Delete channel',
        confirmLabel: 'Delete channel',
        destructive: true,
        focusConfirm: true,
    });
    const accept = document.querySelector('.pcx-confirm-accept');
    const cancel = document.querySelector('.pcx-confirm-cancel');

    assert.equal(accept.getAttribute('data-destructive'), 'true');
    assert.ok(document.activeElement === cancel, 'Cancel holds initial focus even when focusConfirm is passed');

    cancel.click();
    assert.equal(await promise, false);
});

test('removes button listeners on close', async () => {
    resetDom();
    let confirmed = false;
    const raw = showConfirm({ title: 'Cleanup' });
    const promise = raw.then((value) => { confirmed = value; return value; });
    promise.dialog = raw.dialog;
    const accept = document.querySelector('.pcx-confirm-accept');
    accept.click();
    assert.equal(await promise, true);
    assert.equal(confirmed, true);

    // The detached button no longer carries a listener.
    accept.click();
    assert.equal(promise.dialog.isOpen, false);
});
