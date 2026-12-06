/**
 * Regression: a failed upload is an error, so its live region must be
 * assertive (role=alert / aria-live=assertive), not a polite status message.
 *
 * createUploadTaskRow() rendered the per-task state span with a fixed
 * role="status" / aria-live="polite". The span also carries the upload's error
 * text (`task.error` or "Failed") when a task fails, so a screen-reader user
 * only heard about a failed upload after whatever they were currently reading
 * - the same misapplied urgency as a polite validation error. Routine states
 * (queued / uploading / paused / done / canceled) stay polite/status.
 *
 * Assertions stay scalar/boolean on purpose: no deep-diffing of happy-dom
 * nodes (see scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { UPLOAD_STATUS, createUploadTaskRow } = await import(
    '../../src/js/suite/apps/plexistash/upload-queue.js'
);

function stateOf(handle) {
    return handle.element.querySelector('.plexistash-upload-state');
}

test('a failed upload announces assertively, not as polite status', () => {
    // Re-bind the globals inside the test: when several UI test files load
    // together each creates its own happy-dom Window at module top level, so
    // the last one wins and a stale document can otherwise be observed here.
    globalThis.window = window;
    globalThis.document = window.document;

    const task = {
        id: 'f1', name: 'cat.png', size: 10,
        status: UPLOAD_STATUS.failed, progress: 40, attempts: 1,
        error: 'Storage quota exceeded',
    };
    const handle = createUploadTaskRow(task);
    try {
        const state = stateOf(handle);
        assert.equal(state.getAttribute('role'), 'alert',
            'a failed upload is an error alert');
        assert.equal(state.getAttribute('aria-live'), 'assertive',
            'an upload error must interrupt, not wait politely');
        // i18n isolation: the caller-supplied error copy is passed through
        // verbatim; changing the live-region urgency must not rewrite it.
        assert.equal(state.textContent, 'Storage quota exceeded');
    } finally {
        handle.destroy?.();
    }
});

test('routine upload states stay polite/status; a later failure escalates', () => {
    globalThis.window = window;
    globalThis.document = window.document;

    const task = {
        id: 'u1', name: 'clip.mp4', size: 100,
        status: UPLOAD_STATUS.uploading, progress: 25, attempts: 1, error: null,
    };
    const handle = createUploadTaskRow(task);
    try {
        const state = stateOf(handle);

        // Routine progress is a status message: polite/status.
        assert.equal(state.getAttribute('role'), 'status');
        assert.equal(state.getAttribute('aria-live'), 'polite');

        // Transitioning to failed escalates that same region to an alert, and
        // the error copy is still shown verbatim.
        handle.update({ ...task, status: UPLOAD_STATUS.failed, error: 'offline' });
        assert.equal(state.getAttribute('role'), 'alert');
        assert.equal(state.getAttribute('aria-live'), 'assertive');
        assert.equal(state.textContent, 'offline');

        // Retrying returns it to a routine polite status.
        handle.update({ ...task, status: UPLOAD_STATUS.queued, progress: 0, error: null });
        assert.equal(state.getAttribute('role'), 'status');
        assert.equal(state.getAttribute('aria-live'), 'polite');
    } finally {
        handle.destroy?.();
    }
});
