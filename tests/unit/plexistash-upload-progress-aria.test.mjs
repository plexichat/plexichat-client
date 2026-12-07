/**
 * PlexiStash upload rows draw a real XHR percent progress bar. The bar used to
 * be `aria-hidden` with no `role=progressbar` / `aria-valuenow`, and the row gave
 * no `aria-busy`, so assistive tech had no programmatic value for the purely
 * visual indicator. These assertions check scalar ARIA attributes only —
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
globalThis.window = win;
globalThis.document = win.document;

const { addQueueRow } = await import('../../src/js/suite/apps/plexistash/upload.js');

function cleanup() {
    document.querySelectorAll('.plexistash-upload-queue').forEach((el) => el.remove());
}

// markDone schedules a ~10s queue-dismiss timer; stub timers so a failing run
// exits immediately and a passing run does not keep the test process alive.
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

test('upload progress bar exposes progressbar semantics and a live aria-valuenow', () => {
    cleanup();
    const row = addQueueRow('archive.zip', 1024);
    const li = document.querySelector('.plexistash-upload-row');
    const track = li.querySelector('.plexistash-upload-bar-track');
    const fill = li.querySelector('.plexistash-upload-bar');

    assert.equal(track.getAttribute('role'), 'progressbar', 'bar must expose the progressbar role');
    assert.equal(track.getAttribute('aria-valuemin'), '0');
    assert.equal(track.getAttribute('aria-valuemax'), '100');
    assert.equal(track.getAttribute('aria-label'), 'Upload progress for archive.zip');
    assert.equal(track.getAttribute('aria-valuenow'), '0', 'initial value starts at zero');
    assert.equal(track.hasAttribute('aria-hidden'), false, 'the progressbar must not be hidden from AT');
    assert.equal(fill.getAttribute('aria-hidden'), 'true', 'the decorative fill stays hidden');

    row.setProgress(45);
    assert.equal(track.getAttribute('aria-valuenow'), '45', 'aria-valuenow follows the visual width');
    assert.equal(fill.style.width, '45%');

    row.setProgress(130);
    assert.equal(track.getAttribute('aria-valuenow'), '100', 'value is clamped like the visual width');
    assert.equal(fill.style.width, '100%');
    cleanup();
});

test('row advertises aria-busy in flight and clears it on completion', () => withoutQueueTimers(() => {
    cleanup();
    const row = addQueueRow('report.pdf', 2048);
    const li = document.querySelector('.plexistash-upload-row');
    assert.equal(li.getAttribute('aria-busy'), 'true', 'a new upload row is busy');

    row.setProgress(50);
    assert.equal(li.getAttribute('aria-busy'), 'true', 'still busy mid-transfer');

    row.markDone('Done');
    assert.equal(li.getAttribute('aria-busy'), 'false', 'busy state clears on success');

    const track = li.querySelector('.plexistash-upload-bar-track');
    assert.equal(track.getAttribute('aria-valuenow'), '100', 'aria-valuenow reaches 100 on success');
    cleanup();
}));
