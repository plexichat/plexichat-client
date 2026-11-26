// Regression: showMobileServersSheet() is opened by a click on the mobile
// Servers nav item and mounts the sheet at the end of <body>. Focus stayed on
// the trigger, so keyboard users could neither reach the sheet's controls nor
// dismiss it without a long Tab tour of the page. The sheet now lands focus on
// its close button on open, making it immediately navigable and dismissible.
// Scalar/attribute assertions only -- no DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.AppState = undefined;
globalThis.requestAnimationFrame = (cb) => cb();

await import('../../src/js/mobile.js');

function openSheet() {
    document.body.innerHTML = '';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Servers';
    document.body.appendChild(trigger);
    trigger.focus();
    window.MobileManager.showMobileServersSheet();
    const sheet = document.getElementById('mobile-servers-sheet');
    return { trigger, sheet };
}

afterEach(() => { document.body.innerHTML = ''; });

test('a click-opened mobile servers sheet mounts', () => {
    const { sheet } = openSheet();
    assert.ok(sheet, 'sheet is in the document');
    assert.equal(sheet.classList.contains('open'), true, 'sheet is open');
});

test('focus moves off the trigger into the sheet on open', () => {
    const { trigger, sheet } = openSheet();
    const close = sheet.querySelector('.mobile-sheet-close');
    assert.ok(close, 'sheet has a close control');
    assert.equal(document.activeElement === trigger, false, 'focus left the nav trigger');
    assert.equal(sheet.contains(document.activeElement), true, 'focus is inside the sheet');
    assert.equal(document.activeElement === close, true, 'focus landed on the close button');
});

test('the focused close control dismisses the sheet from the keyboard', () => {
    const { sheet } = openSheet();
    const close = sheet.querySelector('.mobile-sheet-close');
    assert.equal(document.activeElement === close, true, 'close button holds focus');
    close.dispatchEvent(new win.MouseEvent('click', { bubbles: true }));
    assert.equal(sheet.classList.contains('open'), false, 'click on the focused close control closes the sheet');
});
