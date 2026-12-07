// Usability regression: pausing a PlexiStash upload only relabelled the row.
// The in-flight XHR keeps emitting progress events (bytes already sent cannot
// be recalled) and setProgress() repainted the row on every tick: "Paused"
// flipped back to a percentage and the bar kept advancing, so the pause control
// looked broken. A paused row now keeps its label and last painted value until
// the user resumes. Scalar/attribute assertions only: no happy-dom DOM diff.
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

test('a paused row holds its state and progress until resumed', () => {
    cleanup();
    const row = addQueueRow('paused.bin', 1024);
    const li = document.querySelector('.plexistash-upload-row');
    const state = li.querySelector('.plexistash-upload-state');
    const track = li.querySelector('.plexistash-upload-bar-track');
    const fill = li.querySelector('.plexistash-upload-bar');
    const pause = li.querySelector('.plexistash-upload-pause');

    row.setProgress(30);
    assert.equal(state.textContent, '30%');
    assert.equal(track.getAttribute('aria-valuenow'), '30');

    click(pause);
    assert.equal(state.textContent, 'Paused');
    assert.equal(row.shouldProceed(), false, 'the queue gate is closed while paused');

    row.setProgress(70);
    assert.equal(state.textContent, 'Paused', 'a progress tick must not overwrite the paused label');
    assert.equal(track.getAttribute('aria-valuenow'), '30', 'the bar keeps its last painted value');
    assert.equal(fill.style.width, '30%');

    click(pause); // resume
    row.setProgress(80);
    assert.equal(state.textContent, '80%', 'progress paints again after resume');
    assert.equal(track.getAttribute('aria-valuenow'), '80');
    cleanup();
});
