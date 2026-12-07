// Usability regression: a PlexiStash upload row that the user cancels must keep
// showing the cancelled state. `setProgress()` already ignores late progress
// ticks once `cancelled` is set, but the two terminal helpers (`markDone` /
// `markFailed`) did not: when the XHR result lands after the cancel click, the
// row flipped to a stale "Done <size>" or "Failed" preview (with Retry), even
// though the queue itself had recorded the task as cancelled. That is a
// misleading success/failure receipt for an upload the user stopped.
//
// Scalar/boolean assertions only; no happy-dom DOM deep-diff. The fix adds no
// new UI string (it preserves the existing localised "Cancelled" label), so it
// stays i18n-neutral, and touches only per-row local state, so the module has
// no new cross-account state to leak on an account switch.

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
// markDone schedules the ~10s queue-dismiss timer once it paints a success row.
// Stub timers only while the test body runs so the failing (before-fix) run
// exits immediately, then restore them for the test runner itself.
function withoutQueueTimers(fn) {
    const rs = globalThis.setTimeout;
    const rc = globalThis.clearTimeout;
    globalThis.setTimeout = () => 0;
    globalThis.clearTimeout = () => {};
    try {
        return fn();
    } finally {
        globalThis.setTimeout = rs;
        globalThis.clearTimeout = rc;
    }
}

test('late success after cancel keeps the cancelled preview, not a stale Done', () => withoutQueueTimers(() => {
    cleanup();
    const row = addQueueRow('report.pdf', 2048);
    const li = document.querySelector('.plexistash-upload-row');
    const state = li.querySelector('.plexistash-upload-state');
    click(li.querySelector('.plexistash-upload-cancel'));
    assert.equal(state.textContent, 'Cancelled', 'cancel paints the cancelled state');

    row.markDone('2.0 KB');

    assert.equal(state.textContent, 'Cancelled', 'a late success must not flip a cancelled row to Done');
    assert.equal(li.classList.contains('is-cancelled'), true, 'row stays cancelled');
    assert.equal(li.classList.contains('is-done'), false, 'row must not gain the done class');
    cleanup();
}));

test('late failure after cancel keeps the cancelled preview, not a stale Failed', () => withoutQueueTimers(() => {
    cleanup();
    const row = addQueueRow('notes.txt');
    const li = document.querySelector('.plexistash-upload-row');
    const state = li.querySelector('.plexistash-upload-state');
    click(li.querySelector('.plexistash-upload-cancel'));

    row.markFailed('Network error');

    assert.equal(state.textContent, 'Cancelled', 'a late error must not flip a cancelled row to Failed');
    assert.equal(li.classList.contains('is-cancelled'), true, 'row stays cancelled');
    assert.equal(li.classList.contains('is-error'), false, 'row must not gain the error class');
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, false, 'the normal cancel Retry affordance stays');
    cleanup();
}));
