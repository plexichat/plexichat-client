/**
 * Large Stash uploads send all bytes (XHR progress hits 100%) before the server
 * finishes decoding/storing the item. The queue row must show an explicit
 * "processing" state during that gap instead of freezing the last sub-100
 * percent next to a full progress bar — otherwise a healthy large upload looks
 * stuck and the user cannot tell it is still in flight.
 *
 * Scalar/boolean assertions only: no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { addQueueRow } = await import('../../src/js/suite/apps/plexistash/upload.js');

function cleanup() {
    document.querySelectorAll('.plexistash-upload-queue').forEach((el) => el.remove());
}

test('setProgress(100) shows an explicit finalizing state while bytes are sent but server is still working', () => {
    const row = addQueueRow('large-archive.zip', 250 * 1024 * 1024);
    const li = document.querySelector('.plexistash-upload-row');
    const state = li.querySelector('.plexistash-upload-state');
    const icon = li.querySelector('i');

    assert.equal(state.textContent, 'Uploading…');
    row.setProgress(50);
    assert.equal(state.textContent, '50%');

    // All bytes are now on the wire; the server has not responded yet.
    row.setProgress(100);
    assert.ok(
        /processing|finaliz/i.test(state.textContent),
        `expected an explicit processing/finalizing label at 100%, got ${JSON.stringify(state.textContent)}`,
    );
    assert.ok(
        icon.className.includes('spinner'),
        'expected the spinner to stay visible while the server finishes the upload',
    );
    // The row is still working: cancel remains available, retry does not.
    assert.equal(li.querySelector('.plexistash-upload-cancel').hidden, false);
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, true);
    cleanup();
});

test('finalizing feedback is reset when a cancelled row is retried', () => {
    const row = addQueueRow('clip.mp4', 1024);
    const li = document.querySelector('.plexistash-upload-row');
    const state = li.querySelector('.plexistash-upload-state');
    row.setProgress(100);
    assert.ok(/processing|finaliz/i.test(state.textContent));

    li.querySelector('.plexistash-upload-cancel').click();
    assert.equal(state.textContent, 'Cancelled');
    li.querySelector('.plexistash-upload-retry').click();
    assert.equal(state.textContent, 'Uploading…');
    assert.ok(!/processing|finaliz/i.test(state.textContent));
    cleanup();
});
