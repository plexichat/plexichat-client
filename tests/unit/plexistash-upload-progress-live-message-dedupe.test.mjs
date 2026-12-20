/**
 * A11y regression: the PlexiStash upload queue panel is a polite live region
 * and each row's state message is the part of it that assistive tech
 * announces. XHR progress is rounded and clamped, so consecutive progress
 * events frequently carry identical copy -- every event past 99.5% paints the
 * same terminal "Processing…" label. Rewriting identical text replaces the
 * live region's text node and re-announces it (WCAG 4.1.3), so the row must
 * only write when the painted copy actually changes. Assertions are scalar
 * (text and text-node identity); no DOM deep-diff.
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

test('repeated 100% ticks keep the live message text node', () => {
    cleanup();
    const row = addQueueRow('clip.mp4', 1000);
    try {
        row.setProgress(100);
        const message = document.querySelector('.plexistash-upload-state-message');
        assert.equal(message.textContent, 'Processing…');
        const painted = message.firstChild;
        assert.ok(painted, 'the terminal label mounted a text node');

        // Rounded progress still reports 100 for every event past 99.5%.
        row.setProgress(100);
        row.setProgress(100);
        assert.equal(message.textContent, 'Processing…');
        assert.equal(
            message.firstChild === painted,
            true,
            'identical terminal copy must not replace the live-region text node',
        );
    } finally {
        cleanup();
    }
});

test('repeated identical percent ticks keep the timer child text node', () => {
    cleanup();
    const row = addQueueRow('report.pdf', 2000);
    try {
        row.setProgress(42);
        const state = document.querySelector('.plexistash-upload-state');
        const value = state.querySelector('.plexistash-upload-state-value');
        const painted = value.firstChild;
        assert.ok(painted, 'the percent mounted a text node');

        row.setProgress(42);
        row.setProgress(42);
        assert.equal(value.textContent, '42%');
        assert.equal(value.firstChild === painted, true, 'identical percent is not rewritten');
        assert.equal(
            state.querySelector('.plexistash-upload-state-message').textContent,
            '',
            'the polite message child stays empty while ticking',
        );
    } finally {
        cleanup();
    }
});

test('a real label change still repaints the live message', () => withoutQueueTimers(() => {
    cleanup();
    const row = addQueueRow('archive.zip', 3000);
    try {
        row.setProgress(100);
        const message = document.querySelector('.plexistash-upload-state-message');
        const processing = message.firstChild;
        row.markDone('Done');
        assert.equal(message.textContent, 'Done', 'the completion label is announced');
        assert.equal(message.firstChild === processing, false, 'a changed label replaces the text node');
        assert.equal(
            document.querySelector('.plexistash-upload-state-value').textContent,
            '',
            'no stale percent remains in the timer child',
        );
    } finally {
        cleanup();
    }
}));
