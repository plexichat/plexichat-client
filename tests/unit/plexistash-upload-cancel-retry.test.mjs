import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { addQueueRow } = await import('../../src/js/suite/apps/plexistash/upload.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}
function cleanup() {
    document.querySelectorAll('.plexistash-upload-queue').forEach((el) => el.remove());
}

test('addQueueRow renders a labelled cancel control while working', () => {
    const row = addQueueRow('report.pdf', 2048);
    const li = document.querySelector('.plexistash-upload-row');
    assert.ok(li.classList.contains('is-working'));
    const cancel = li.querySelector('.plexistash-upload-cancel');
    assert.equal(cancel.getAttribute('aria-label'), 'Cancel upload of report.pdf');
    assert.equal(cancel.hidden, false);
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, true);
    cleanup();
});

test('cancel marks the row cancelled, fires onCancel and offers retry', () => {
    let cancelled = 0;
    const row = addQueueRow('photo.png');
    row.setHandlers({ onCancel: () => { cancelled += 1; } });
    const li = document.querySelector('.plexistash-upload-row');
    row.setProgress(45);
    assert.equal(li.querySelector('.plexistash-upload-state').textContent, '45%');

    click(li.querySelector('.plexistash-upload-cancel'));
    assert.ok(li.classList.contains('is-cancelled'));
    assert.equal(li.querySelector('.plexistash-upload-state').textContent, 'Cancelled');
    assert.equal(li.querySelector('.plexistash-upload-cancel').hidden, true);
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, false);
    assert.equal(cancelled, 1);
    assert.equal(row.isCancelled(), true);

    row.setProgress(80);
    assert.equal(li.querySelector('.plexistash-upload-state').textContent, 'Cancelled', 'cancelled rows ignore progress');
    cleanup();
});

test('retry resets the row to working and fires onRetry', () => {
    let retries = 0;
    const row = addQueueRow('notes.txt');
    row.setHandlers({ onRetry: () => { retries += 1; } });
    const li = document.querySelector('.plexistash-upload-row');
    click(li.querySelector('.plexistash-upload-cancel'));

    click(li.querySelector('.plexistash-upload-retry'));
    assert.ok(li.classList.contains('is-working'));
    assert.ok(!li.classList.contains('is-cancelled'));
    assert.equal(li.querySelector('.plexistash-upload-state').textContent, 'Uploading…');
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, true);
    assert.equal(li.querySelector('.plexistash-upload-cancel').hidden, false);
    assert.equal(row.isCancelled(), false);
    assert.equal(retries, 1);
    cleanup();
});

test('markFailed offers retry while markDone hides all recovery controls', () => {
    const row = addQueueRow('data.csv');
    const li = document.querySelector('.plexistash-upload-row');
    row.markFailed('Network error');
    assert.ok(li.classList.contains('is-error'));
    assert.equal(li.querySelector('.plexistash-upload-state').textContent, 'Network error');
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, false);
    assert.equal(li.querySelector('.plexistash-upload-cancel').hidden, true);

    row.reset();
    row.markDone('1.2 KB');
    assert.ok(li.classList.contains('is-done'));
    assert.equal(li.querySelector('.plexistash-upload-retry').hidden, true);
    assert.equal(li.querySelector('.plexistash-upload-cancel').hidden, true);
    cleanup();
});

test('uploadStashFiles wires cancel/retry handlers and reports cancellations', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /onCancel: \(\) =>/);
    assert.match(source, /onRetry: \(\) => void runUpload\(\)/);
    assert.match(source, /row\.isCancelled\(\)/);
    // The payload carries the four counters; additive fields (e.g. summary)
    // may follow without weakening this guard.
    assert.match(source, /detail: \{ uploaded, failed, cancelled, items(?:, [^}]*)? \}/);
    assert.match(source, /plexistash:upload-cancelled/);
});
