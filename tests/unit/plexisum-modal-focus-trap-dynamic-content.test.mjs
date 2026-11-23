// Regression: the PlexiSum modal focus trap kept working only while the
// control that had focus stayed mounted. When an async load or re-render
// replaced the dialog's contents, the focused node was detached, focus fell
// back to <body>, and the next Tab escaped into the page behind the modal.
// Assertions are scalar / boolean only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
const doc = window.document;

const { trapFocus } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/a11y.js'
);

function mount() {
    doc.body.innerHTML = `
        <button id="opener">Open dialog</button>
        <div id="dialog" role="dialog" aria-modal="true" tabindex="-1">
            <button id="old-1">Old one</button>
            <button id="old-2">Old two</button>
        </div>
        <button id="behind">Control behind the modal</button>
    `;
    return {
        dialog: doc.getElementById('dialog'),
        opener: doc.getElementById('opener'),
        behind: doc.getElementById('behind'),
    };
}

function tab(target) {
    const event = new window.KeyboardEvent('keydown', {
        key: 'Tab', bubbles: true, cancelable: true,
    });
    target.dispatchEvent(event);
    return event;
}

test('after async content replacement Tab re-enters the live control instead of escaping', () => {
    const { dialog, behind } = mount();
    const detach = trapFocus(dialog, doc);
    doc.getElementById('old-2').focus();

    // The search results / member list arrives and the rows are replaced,
    // detaching the focused node. The browser drops focus back to <body>.
    dialog.innerHTML = '<button id="new-1">New one</button><button id="new-2">New two</button>';
    assert.equal(doc.activeElement === doc.body, true, 'focus fell back to the page after the row was detached');

    // A real browser dispatches that Tab on <body>, so it must reach the trap
    // even though focus is currently outside the dialog panel.
    const event = tab(doc);
    assert.equal(event.defaultPrevented, true, 'the modal trap handles Tab after a re-render');
    assert.equal(doc.activeElement.id, 'new-1', 'Tab lands on the live first control');
    assert.equal(doc.activeElement === behind, false, 'focus does not escape to the page behind');
    assert.equal(doc.getElementById('new-1').isConnected, true, 'no stale detached node is focused');
    detach();
});

test('after rows are appended Shift+Tab wraps to the live last control', () => {
    const { dialog } = mount();
    const detach = trapFocus(dialog, doc);
    doc.getElementById('old-1').focus();

    dialog.insertAdjacentHTML('beforeend', '<button id="appended">Appended</button>');
    doc.getElementById('appended').focus();
    const event = tab(doc.getElementById('appended'));
    const shifted = new window.KeyboardEvent('keydown', {
        key: 'Tab', bubbles: true, cancelable: true, shiftKey: true,
    });
    dialog.dispatchEvent(shifted);

    assert.equal(event.defaultPrevented, true, 'the trap owns Tab on the live rows');
    assert.equal(shifted.defaultPrevented, true, 'the trap owns Shift+Tab on the live rows');
    assert.equal(doc.activeElement.id, 'appended', 'Shift+Tab wraps to the newly appended live row');
    detach();
});
