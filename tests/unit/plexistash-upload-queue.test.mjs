import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const {
    UPLOAD_STATUS,
    createUploadQueue,
    uploadStatusLabel,
    createUploadTaskRow,
    formatUploadSummary,
} = await import('../../src/js/suite/apps/plexistash/upload-queue.js');

function click(el) {
    el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
}

test('createUploadQueue tracks progress and gates canceled/paused tasks', () => {
    const q = createUploadQueue();
    q.add({ id: 'a', name: 'a.txt', size: 10 });
    q.start('a');
    assert.equal(q.shouldProceed('a'), true);
    q.setProgress('a', 42);
    assert.equal(q.get('a').progress, 42);
    assert.equal(uploadStatusLabel(q.get('a')), '42%');
    q.setProgress('a', 999);
    assert.equal(q.get('a').progress, 100);

    q.pause('a');
    assert.equal(q.get('a').status, UPLOAD_STATUS.paused);
    assert.equal(q.waitWhilePaused('a'), true);
    assert.equal(q.shouldProceed('a'), false);
    q.resume('a');
    assert.equal(q.get('a').status, UPLOAD_STATUS.queued);

    q.cancel('a');
    assert.equal(q.shouldProceed('a'), false);
    q.setProgress('a', 80); // ignored once canceled
    assert.equal(q.get('a').progress, 100);
});

test('createUploadQueue supports retry with reset progress and attempt count', () => {
    const q = createUploadQueue();
    q.add({ id: 'b', name: 'b.pdf' });
    q.start('b');
    q.setProgress('b', 60);
    q.fail('b', 'network');
    assert.equal(q.get('b').status, UPLOAD_STATUS.failed);
    assert.equal(q.get('b').error, 'network');
    q.retry('b');
    assert.equal(q.get('b').status, UPLOAD_STATUS.queued);
    assert.equal(q.get('b').progress, 0);
    assert.equal(q.get('b').attempts, 1);
    q.start('b');
    q.complete('b', { id: 9 });
    assert.equal(q.get('b').status, UPLOAD_STATUS.done);
    assert.equal(q.get('b').item.id, 9);
});

test('summary reports partial failures and all-failed batches', () => {
    const q = createUploadQueue();
    ['a', 'b', 'c'].forEach((id) => q.add({ id, name: id }));
    q.start('a'); q.complete('a');
    q.start('b'); q.fail('b', 'boom');
    q.start('c'); q.cancel('c');
    const s = q.summary();
    assert.equal(s.total, 3);
    assert.equal(s.done, 1);
    assert.equal(s.failed, 1);
    assert.equal(s.canceled, 1);
    assert.equal(s.hasPartialFailure, true);
    assert.equal(s.allFailed, false);
    assert.match(formatUploadSummary(s), /partial|review|failed/i);

    const q2 = createUploadQueue();
    q2.add({ id: 'x' }); q2.start('x'); q2.fail('x', 'offline');
    assert.equal(q2.summary().allFailed, true);
    assert.equal(q2.summary().hasPartialFailure, false);
});

test('createUploadTaskRow renders status and contextual actions', () => {
    const calls = [];
    const task = { id: 'u1', name: 'clip.mp4', size: 100, status: UPLOAD_STATUS.uploading, progress: 25, attempts: 1, error: null };
    const handle = createUploadTaskRow(task, {
        onPause: (id) => calls.push(['pause', id]),
        onResume: (id) => calls.push(['resume', id]),
        onCancel: (id) => calls.push(['cancel', id]),
        onRetry: (id) => calls.push(['retry', id]),
    });
    const row = handle.element;
    assert.equal(row.querySelector('.plexistash-upload-name').textContent, 'clip.mp4');
    assert.equal(row.querySelector('.plexistash-upload-state').textContent, '25%');

    const pause = row.querySelector('[aria-label="Pause upload"]');
    const resume = row.querySelector('[aria-label="Resume upload"]');
    const cancel = row.querySelector('[aria-label="Cancel upload"]');
    const retry = row.querySelector('[aria-label="Retry upload"]');
    assert.equal(pause.hidden, false);
    assert.equal(resume.hidden, true);
    assert.equal(cancel.hidden, false);
    assert.equal(retry.hidden, true);
    click(pause); click(cancel);

    handle.update({ ...task, status: UPLOAD_STATUS.failed, progress: 25, error: 'oops' });
    assert.equal(retry.hidden, false);
    assert.equal(pause.hidden, true);
    assert.equal(row.querySelector('.plexistash-upload-state').textContent, 'oops');
    click(retry);

    handle.update({ ...task, status: UPLOAD_STATUS.paused });
    assert.equal(resume.hidden, false);
    click(resume);

    assert.deepEqual(calls, [['pause', 'u1'], ['cancel', 'u1'], ['retry', 'u1'], ['resume', 'u1']]);
});

test('upload.js wires pause/cancel/retry and partial-failure reporting', () => {
    const source = fs.readFileSync(
        new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url),
        'utf8',
    );
    assert.match(source, /createUploadQueue/);
    assert.match(source, /formatUploadSummary/);
    assert.match(source, /plexistash-upload-pause/);
    assert.match(source, /shouldProceed/);
    assert.match(source, /hasPartialFailure/);
});
