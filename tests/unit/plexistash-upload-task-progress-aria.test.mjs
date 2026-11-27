/**
 * Regression: createUploadTaskRow() drew a purely visual upload progress bar
 * that was aria-hidden with no progressbar role or aria-valuenow, so assistive
 * tech could not report transfer progress. The track now exposes progressbar
 * semantics and the update path keeps aria-valuenow in sync with the fill.
 * Scalar/attribute assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { UPLOAD_STATUS, createUploadTaskRow } = await import(
    '../../src/js/suite/apps/plexistash/upload-queue.js'
);

function uploadingTask(progress) {
    return {
        id: 'u1', name: 'clip.mp4', size: 100,
        status: UPLOAD_STATUS.uploading, progress, attempts: 1, error: null,
    };
}

test('task-row progress bar exposes named progressbar semantics', () => {
    const handle = createUploadTaskRow(uploadingTask(25));
    const row = handle.element;
    const track = row.querySelector('.plexistash-upload-bar-track');
    const fill = row.querySelector('.plexistash-upload-bar');
    assert.ok(track, 'track exists');
    assert.equal(track.getAttribute('role'), 'progressbar', 'bar must expose the progressbar role');
    assert.equal(track.getAttribute('aria-label'), 'Upload progress for clip.mp4', 'progressbar has an accessible name');
    assert.equal(track.getAttribute('aria-valuemin'), '0');
    assert.equal(track.getAttribute('aria-valuemax'), '100');
    assert.equal(track.getAttribute('aria-valuenow'), '25', 'initial value reflects the task progress');
    assert.equal(track.hasAttribute('aria-hidden'), false, 'the progressbar must not be hidden from AT');
    assert.equal(fill.getAttribute('aria-hidden'), 'true', 'decorative fill stays hidden');
});

test('task-row update path synchronizes aria-valuenow with the visual width', () => {
    const handle = createUploadTaskRow(uploadingTask(0));
    const track = handle.element.querySelector('.plexistash-upload-bar-track');
    const fill = handle.element.querySelector('.plexistash-upload-bar');
    assert.equal(track.getAttribute('aria-valuenow'), '0');

    handle.update(uploadingTask(47));
    assert.equal(track.getAttribute('aria-valuenow'), '47', 'value follows the percent');
    assert.equal(fill.style.width, '47%');

    handle.update(uploadingTask(130));
    assert.equal(track.getAttribute('aria-valuenow'), '100', 'value is clamped');
    assert.equal(fill.style.width, '100%');

    handle.update(uploadingTask(NaN));
    assert.equal(track.getAttribute('aria-valuenow'), '0', 'non-finite progress falls back to zero');
});
