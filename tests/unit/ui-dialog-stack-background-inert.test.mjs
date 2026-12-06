// Regression: the dialog-stack service trapped focus and hid ancestor dialogs
// but never inerted the page behind the dialog, leaving it reachable by screen
// readers. Assertions are scalar / attribute based only -- no DOM deep-diff.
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
    closeActiveDialog,
} = await import('../../src/js/ui/dialog-stack.js');

const { DIALOG_INERT_MARKER } = await import('../../src/js/ui/dialog-inert.js');

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

function makeSibling(id) {
    const el = document.createElement('div');
    el.id = id;
    document.body.appendChild(el);
    return el;
}

function key(name) {
    const target = document.activeElement || document.body;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: name, bubbles: true, cancelable: true,
    }));
}

test('dialog-stack inerts page siblings on open and restores them on close', () => {
    resetDom();
    const page = makeSibling('page');
    const opener = makeSibling('opener');
    opener.focus();

    const dialog = createDialog({ title: 'Background' });
    dialog.open();

    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(page.hasAttribute('inert'), true);
    assert.equal(page.getAttribute('aria-hidden'), 'true');
    assert.equal(opener.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(dialog.element.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(dialog.element.hasAttribute('inert'), false);

    dialog.close();

    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(page.hasAttribute('inert'), false);
    assert.equal(page.hasAttribute('aria-hidden'), false);
    assert.equal(opener.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(opener.hasAttribute('inert'), false);
    assert.equal(document.activeElement === opener, true);
});

test('focus is inside the dialog before the opener becomes inert', () => {
    resetDom();
    const opener = makeSibling('opener-order');
    opener.focus();

    const dialog = createDialog({ title: 'Ordering' });
    dialog.open();

    assert.equal(opener.hasAttribute('inert'), true);
    assert.equal(dialog.element.contains(document.activeElement), true);
    dialog.close();
});

test('every dismissal path releases the background inert state once', () => {
    resetDom();
    const page = makeSibling('page-paths');

    let dialog = openDialog({ title: 'Escape' });
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true);
    key('Escape');
    assert.equal(dialog.isOpen, false);
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(page.hasAttribute('inert'), false);

    dialog = openDialog({ title: 'Backdrop' });
    dialog.backdrop.dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(dialog.isOpen, false);
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);

    dialog = openDialog({ title: 'Close button' });
    dialog.closeButton.click();
    assert.equal(dialog.isOpen, false);
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);

    dialog = openDialog({ title: 'Stack helper' });
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(closeActiveDialog('done'), true);
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(page.hasAttribute('aria-hidden'), false);
});

test('nested dialogs keep the page inert until the last one closes', () => {
    resetDom();
    const page = makeSibling('page-nested');

    const parent = openDialog({ title: 'Parent' });
    const child = openDialog({ title: 'Child' });

    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(parent.element.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(child.element.hasAttribute(DIALOG_INERT_MARKER), false);

    child.close();
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), true);
    assert.equal(parent.element.hasAttribute('inert'), false);

    parent.close();
    assert.equal(page.hasAttribute(DIALOG_INERT_MARKER), false);
    assert.equal(page.hasAttribute('inert'), false);
    assert.equal(getActiveDialog(), null);
});
