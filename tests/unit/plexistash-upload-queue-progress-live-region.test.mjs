/**
 * Regression: the legacy PlexiStash upload queue panel is a polite live region
 * and each per-file row used to write the advancing percentage straight into
 * it ("1%", "2%", ...), so assistive tech re-announced every progress tick.
 * The ticking value now lives in a child with role=timer / aria-live=off while
 * the parent status region keeps only the stable label. Scalar assertions
 * only (no happy-dom DOM deep-diff).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window();
function bindGlobals() {
    globalThis.window = win;
    globalThis.document = win.document;
}
bindGlobals();

const { addQueueRow } = await import('../../src/js/suite/apps/plexistash/upload.js');

function cleanup() {
    document.querySelectorAll('.plexistash-upload-queue').forEach((el) => el.remove());
}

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

test('queue panel stays polite while the percent sits in an aria-live=off timer child', () => {
    cleanup();
    const row = addQueueRow('clip.mp4', 1000);
    try {
        const panel = document.querySelector('.plexistash-upload-queue');
        assert.equal(panel.getAttribute('role'), 'status', 'parent queue stays a status');
        assert.equal(panel.getAttribute('aria-live'), 'polite', 'parent queue stays polite');

        const state = document.querySelector('.plexistash-upload-state');
        const value = state.querySelector('.plexistash-upload-state-value');
        const message = state.querySelector('.plexistash-upload-state-message');
        assert.ok(value, 'ticking value child exists');
        assert.equal(value.getAttribute('role'), 'timer');
        assert.equal(value.getAttribute('aria-live'), 'off', 'ticking percent cannot re-announce');
        assert.equal(message.getAttribute('aria-live'), null, 'stable message inherits parent semantics');

        row.setProgress(25);
        assert.equal(value.textContent, '25%');
        assert.equal(message.textContent, '', 'polite parent carries no rapidly-changing live text');
        assert.equal(state.textContent, '25%', 'visible text is unchanged');
    } finally {
        cleanup();
    }
});

test('progress ticks update the timer child but not the parent live text', () => {
    cleanup();
    const row = addQueueRow('report.pdf', 2000);
    try {
        const state = document.querySelector('.plexistash-upload-state');
        const value = state.querySelector('.plexistash-upload-state-value');
        const message = state.querySelector('.plexistash-upload-state-message');
        row.setProgress(10);
        row.setProgress(11);
        row.setProgress(12);
        assert.equal(value.textContent, '12%', 'timer child follows the percent');
        assert.equal(state.textContent, '12%', 'visible percent still renders');
        assert.equal(message.textContent, '', 'stable live text does not re-announce each tick');
        assert.equal(value.getAttribute('aria-live'), 'off');
    } finally {
        cleanup();
    }
});

test('terminal labels return to the live message child and clear the timer', () => withoutQueueTimers(() => {
    cleanup();
    const row = addQueueRow('archive.zip', 3000);
    try {
        const state = document.querySelector('.plexistash-upload-state');
        row.setProgress(50);
        row.markDone('Done');
        assert.equal(state.querySelector('.plexistash-upload-state-message').textContent, 'Done',
            'stable completion label is announced once');
        assert.equal(state.querySelector('.plexistash-upload-state-value').textContent, '',
            'no stale percent remains in the timer child');
        assert.equal(state.textContent, 'Done');
        assert.equal(document.querySelector('.plexistash-upload-queue').getAttribute('aria-live'), 'polite');
    } finally {
        cleanup();
    }
}));
