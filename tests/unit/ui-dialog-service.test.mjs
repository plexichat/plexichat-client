import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createDialog, openDialog, getActiveDialog, closeActiveDialog } = await import(
    '../../src/js/ui/dialog.js'
);

function keydown(key, options = {}) {
    return new window.KeyboardEvent('keydown', { key, bubbles: true, ...options });
}

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

// Never let a failed assertion leave a dialog open: its document-level key
// handler and unresolved `closed` promise would otherwise leak into other tests.
afterEach(() => {
    while (closeActiveDialog(undefined)) { /* close the whole stack */ }
});

test('open() renders a labelled, modal dialog and moves focus inside', () => {
    resetDom();
    const opener = document.createElement('button');
    opener.textContent = 'Open';
    document.body.appendChild(opener);
    opener.focus();

    const field = document.createElement('input');
    const dialog = createDialog({ title: 'Settings', content: field, showCloseButton: false }).open();

    const root = dialog.element;
    assert.equal(root.getAttribute('role'), 'dialog');
    assert.equal(root.getAttribute('aria-modal'), 'true');
    const labelledBy = root.getAttribute('aria-labelledby');
    assert.equal(document.getElementById(labelledBy).textContent, 'Settings');
    assert.ok(document.activeElement === field, 'first focusable control receives focus');
    assert.ok(getActiveDialog() === dialog);

    dialog.close('done');
    assert.equal(document.body.contains(root), false);
    assert.ok(document.activeElement === opener, 'focus returns to the opener');
    assert.equal(getActiveDialog(), null);
});

test('a string body is set as text, never parsed as HTML', () => {
    resetDom();
    const dialog = createDialog({ title: 'Safe', content: '<img src=x onerror=alert(1)>' }).open();
    assert.equal(dialog.body.querySelector('img'), null);
    assert.match(dialog.body.textContent, /<img src=x onerror=alert\(1\)>/);
    dialog.close();
});

test('Escape closes the topmost dialog and resolves the closed promise', async () => {
    resetDom();
    let closedWith;
    const bottom = createDialog({ title: 'Bottom' });
    const top = createDialog({ title: 'Top', onClose: (value) => { closedWith = value; } });
    bottom.open();
    top.open();

    document.dispatchEvent(keydown('Escape'));
    assert.equal(top.isOpen, false, 'only the topmost dialog closes');
    assert.equal(bottom.isOpen, true);
    assert.equal(await top.closed, undefined);
    assert.equal(closedWith, undefined);

    document.dispatchEvent(keydown('Escape'));
    assert.equal(bottom.isOpen, false);
    bottom.close();
});

test('closeOnEscape=false consumes Escape without closing and hands it to onEscape', () => {
    resetDom();
    let escapes = 0;
    const dialog = createDialog({
        title: 'Palette',
        closeOnEscape: false,
        onEscape: () => { escapes += 1; },
    }).open();
    const event = keydown('Escape', { cancelable: true });
    document.dispatchEvent(event);
    assert.equal(dialog.isOpen, true, 'the dialog is not dismissed');
    assert.equal(escapes, 1, 'the consumer still receives the key');
    assert.equal(event.defaultPrevented, true, 'the top layer owns Escape');
    dialog.close();
});

test('backdrop click closes, but a click inside the panel does not', () => {
    resetDom();
    const dialog = createDialog({ title: 'Backdrop' }).open();
    dialog.panel.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(dialog.isOpen, true);
    dialog.backdrop.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    assert.equal(dialog.isOpen, false);
});

test('Tab and Shift+Tab wrap inside the dialog and remove listeners on close', () => {
    resetDom();
    const first = document.createElement('button');
    const last = document.createElement('button');
    const dialog = createDialog({ title: 'Trap', showCloseButton: false });
    dialog.footer.append(first, last);
    dialog.open();

    first.focus();
    document.dispatchEvent(keydown('Tab', { shiftKey: true }));
    assert.ok(document.activeElement === last, 'Shift+Tab from the first wraps to the last');

    document.dispatchEvent(keydown('Tab'));
    assert.ok(document.activeElement === first, 'Tab from the last wraps to the first');

    dialog.close('ok');
    const stray = createDialog({ title: 'Stray' }).open();
    try {
        document.dispatchEvent(keydown('Tab'));
        assert.ok(document.activeElement === stray.closeButton, 'stale handler did not steal Tab');
    } finally {
        stray.close();
    }
});

test('openDialog / closeActiveDialog convenience helpers work', async () => {
    resetDom();
    const handle = openDialog({ title: 'Convenience' });
    assert.ok(getActiveDialog() === handle);
    assert.equal(closeActiveDialog('value'), true);
    assert.equal(await handle.closed, 'value');
});
