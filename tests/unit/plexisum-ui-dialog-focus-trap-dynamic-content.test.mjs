// Regression: the shared PlexiSum local-viewer dialog helper kept its Tab trap
// on the overlay element. When a re-render detached the focused control, focus
// fell back to <body> and the Tab keydown was dispatched there -- it never
// reached an overlay-scoped listener, so Tab escaped into the page behind the
// modal. Assertions are scalar / boolean only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
const doc = window.document;

const { createDialog } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/ui-dialog.js'
);

function tab(target, shiftKey = false) {
    const event = new window.KeyboardEvent('keydown', {
        key: 'Tab', bubbles: true, cancelable: true, shiftKey,
    });
    target.dispatchEvent(event);
    return event;
}

test('focus trap survives dynamic content replacement (Tab re-enters live control)', () => {
    const dialog = createDialog({ title: 'Mapping', doc, onEscape: () => {} });
    const behind = doc.createElement('button');
    behind.id = 'behind';
    doc.body.appendChild(behind);
    dialog.open();

    const old = doc.createElement('button');
    old.id = 'old';
    dialog.body.appendChild(old);
    old.focus();
    assert.equal(doc.activeElement.id, 'old', 'focus starts on the dialog control');

    // Async content arrives: the focused control is detached, dropping focus
    // back to <body>. A real browser dispatches the next Tab on <body>/document.
    dialog.body.innerHTML = '<button id="new-1">New one</button><button id="new-2">New two</button>';
    assert.equal(doc.activeElement === doc.body, true, 'focus fell back to the page after the row was detached');

    const event = tab(doc);
    assert.equal(event.defaultPrevented, true, 'the modal trap handles Tab after a re-render');
    assert.equal(doc.activeElement.id, 'new-1', 'Tab lands on the live first control');
    assert.equal(doc.activeElement === behind, false, 'focus does not escape to the page behind');
    assert.equal(doc.getElementById('new-1').isConnected, true, 'no stale detached node is focused');
    dialog.close();
});

test('focus trap still cycles live controls when focus remains inside', () => {
    const dialog = createDialog({ title: 'Mapping', doc, onEscape: () => {} });
    dialog.open();
    dialog.body.innerHTML = '<button id="a">A</button><button id="b">B</button>';
    const last = doc.getElementById('b');
    last.focus();

    const event = tab(last);
    assert.equal(event.defaultPrevented, true, 'the trap owns Tab on the last live control');
    assert.equal(doc.activeElement.id, 'a', 'Tab wraps to the live first control');

    const first = doc.getElementById('a');
    const shifted = tab(first, true);
    assert.equal(shifted.defaultPrevented, true, 'the trap owns Shift+Tab on the first live control');
    assert.equal(doc.activeElement.id, 'b', 'Shift+Tab wraps to the live last control');
    dialog.close();
});

test('closing the dialog releases the document-level Tab listener', () => {
    const dialog = createDialog({ title: 'Mapping', doc, onEscape: () => {} });
    dialog.open();
    dialog.close();
    const event = tab(doc);
    assert.equal(event.defaultPrevented, false, 'Tab is no longer trapped after close');
});
