// Regression: addQueueRow()'s pause control is a retained node across a
// cancel -> retry (row.reset()/setWorking()) cycle. Pausing rewrote the button's
// aria-label/title/glyph to "Resume", but reset() only restored the local
// `paused` flag and visibility, leaving the button announcing "Resume upload"
// while the next click actually paused. syncPauseControl() now refreshes the
// retained control on both the click path and the reset path.
// Scalar/attribute assertions only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
win.showToast = () => {};
win.dispatchEvent = () => true;

const { addQueueRow } = await import('../../src/js/suite/apps/plexistash/upload.js');

function click(el) {
    el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function cleanup() {
    document.querySelectorAll('.plexistash-upload-queue').forEach((el) => el.remove());
}

test('pause control starts with a Pause name', () => {
    cleanup();
    addQueueRow('report.pdf');
    const pause = document.querySelector('.plexistash-upload-pause');
    assert.equal(pause.getAttribute('aria-label'), 'Pause upload of report.pdf');
    assert.equal(pause.title, 'Pause upload');
    assert.equal(pause.textContent, '\u23f8');
    cleanup();
});

test('pause click flips the retained control to Resume', () => {
    cleanup();
    addQueueRow('report.pdf');
    const pause = document.querySelector('.plexistash-upload-pause');
    click(pause);
    assert.equal(pause.getAttribute('aria-label'), 'Resume upload of report.pdf');
    assert.equal(pause.title, 'Resume upload');
    assert.equal(pause.textContent, '\u25b6');
    cleanup();
});

test('cancel + retry refreshes the retained control back to Pause', () => {
    cleanup();
    addQueueRow('report.pdf');
    const li = document.querySelector('.plexistash-upload-row');
    const pause = li.querySelector('.plexistash-upload-pause');
    click(pause);
    assert.equal(pause.getAttribute('aria-label'), 'Resume upload of report.pdf');
    click(li.querySelector('.plexistash-upload-cancel'));
    assert.equal(pause.hidden, true);
    click(li.querySelector('.plexistash-upload-retry'));
    assert.equal(pause.hidden, false);
    assert.equal(pause.getAttribute('aria-label'), 'Pause upload of report.pdf', 'reset refreshes the accessible name');
    assert.equal(pause.title, 'Pause upload');
    assert.equal(pause.textContent, '\u23f8');
    click(pause);
    assert.equal(pause.getAttribute('aria-label'), 'Resume upload of report.pdf', 'the next click pauses and re-announces Resume');
    cleanup();
});
