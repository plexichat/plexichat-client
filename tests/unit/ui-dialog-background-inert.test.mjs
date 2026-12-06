import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createDialog, closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function makeSibling(tag = 'button') {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
}

function resetDom() {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
}

afterEach(() => {
    while (closeActiveDialog(undefined)) { /* drain the whole stack */ }
});

test('open() marks background siblings inert and aria-hidden', () => {
    resetDom();
    const pageContent = makeSibling('div');
    const opener = makeSibling('button');
    opener.focus();

    const dialog = createDialog({ title: 'Background' }).open();

    for (const el of [pageContent, opener]) {
        assert.equal(el.hasAttribute('data-dialog-inerted'), true);
        assert.equal(el.hasAttribute('inert'), true);
        assert.equal(el.getAttribute('aria-hidden'), 'true');
    }
    assert.equal(dialog.element.hasAttribute('data-dialog-inerted'), false);
    assert.equal(dialog.element.hasAttribute('inert'), false);
    assert.notEqual(dialog.element.getAttribute('aria-hidden'), 'true');

    dialog.close();
});

test('close() removes the inert markers and restores the opener', () => {
    resetDom();
    const pageContent = makeSibling('div');
    const opener = makeSibling('button');
    opener.focus();

    const dialog = createDialog({ title: 'Background' }).open();
    assert.equal(pageContent.hasAttribute('data-dialog-inerted'), true);

    dialog.close();

    assert.equal(pageContent.hasAttribute('data-dialog-inerted'), false);
    assert.equal(pageContent.hasAttribute('inert'), false);
    assert.equal(pageContent.hasAttribute('aria-hidden'), false);
    assert.equal(document.body.contains(dialog.element), false);
    assert.ok(document.activeElement === opener, 'opener is interactive again');
});

test('stacked dialogs inert the parent then unwind markers as each closes', () => {
    resetDom();
    const pageContent = makeSibling('div');

    const parent = createDialog({ title: 'Parent' }).open();
    assert.equal(parent.element.hasAttribute('data-dialog-inerted'), false);
    assert.equal(pageContent.hasAttribute('data-dialog-inerted'), true);

    const child = createDialog({ title: 'Child' }).open();
    assert.equal(parent.element.getAttribute('inert'), '');
    assert.equal(parent.element.getAttribute('aria-hidden'), 'true');
    assert.equal(parent.element.hasAttribute('data-dialog-inerted'), true);
    assert.equal(child.element.hasAttribute('data-dialog-inerted'), false);

    child.close();
    assert.equal(parent.element.hasAttribute('data-dialog-inerted'), false);
    assert.equal(parent.element.hasAttribute('inert'), false);
    assert.equal(parent.element.hasAttribute('aria-hidden'), false);
    assert.equal(pageContent.hasAttribute('data-dialog-inerted'), true);

    parent.close();
    assert.equal(pageContent.hasAttribute('data-dialog-inerted'), false);
    assert.equal(pageContent.hasAttribute('inert'), false);
    assert.equal(pageContent.hasAttribute('aria-hidden'), false);
});
