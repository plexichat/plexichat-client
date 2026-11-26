import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { openDialog, closeActiveDialog } = await import('../../src/js/ui/dialog.js');

function makeButton(label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    document.body.appendChild(button);
    return button;
}

// A modal's opener is frequently re-rendered while the dialog is open (e.g. a
// message action row is rebuilt after an optimistic update). Closing must not
// strand focus on <body>; it should land back in the still-open parent dialog.
test('nested dialog close restores focus into the parent when the opener was re-rendered', () => {
    const pageOpener = makeButton('Open parent');
    pageOpener.focus();
    const parent = openDialog({ title: 'Parent' });

    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open child';
    parent.body.appendChild(opener);
    opener.focus();

    const child = openDialog({ title: 'Child' });
    assert.equal(child.isOpen, true);
    assert.equal(parent.isOpen, true);

    // Simulate the parent's body being re-rendered while the child is open.
    parent.body.replaceChildren();

    child.close();

    assert.equal(child.isOpen, false);
    assert.equal(parent.isOpen, true);
    assert.equal(
        parent.element.contains(document.activeElement),
        true,
        'focus lands on a live control inside the still-open parent dialog',
    );

    parent.close();
});

test('nested dialog close skips a disabled opener and restores focus into the parent', () => {
    const pageOpener = makeButton('Open parent');
    pageOpener.focus();
    const parent = openDialog({ title: 'Parent' });

    const opener = document.createElement('button');
    opener.type = 'button';
    opener.textContent = 'Open child';
    parent.body.appendChild(opener);
    opener.focus();

    const child = openDialog({ title: 'Child' });
    opener.disabled = true;

    child.close();

    assert.equal(parent.isOpen, true);
    assert.equal(
        parent.element.contains(document.activeElement),
        true,
        'a disabled opener is not focused; focus returns inside the parent',
    );

    parent.close();
});
