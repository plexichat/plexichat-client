/**
 * Regression: the per-task upload state span is role=status / aria-live=polite
 * and used to hold the live percentage directly ("1%", "2%", ...). Each
 * progress event mutated that polite live region, so assistive tech
 * re-announced the rapidly changing number. The ticking value now lives in a
 * child with role=timer / aria-live=off while the parent status announces only
 * the stable "Uploading…" label. Scalar assertions only (no DOM deep-diff).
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

const { UPLOAD_STATUS, createUploadTaskRow } = await import(
    '../../src/js/suite/apps/plexistash/upload-queue.js'
);

function uploadingTask(progress) {
    return {
        id: 'u1', name: 'clip.mp4', size: 100,
        status: UPLOAD_STATUS.uploading, progress, attempts: 1, error: null,
    };
}

test('live percent is isolated in a role=timer / aria-live=off child', () => {
    bindGlobals();
    const handle = createUploadTaskRow(uploadingTask(25));
    try {
        const state = handle.element.querySelector('.plexistash-upload-state');
        const value = state.querySelector('.plexistash-upload-state-value');
        assert.ok(value, 'ticking value child exists');
        assert.equal(value.getAttribute('role'), 'timer');
        assert.equal(value.getAttribute('aria-live'), 'off');
        assert.equal(state.getAttribute('role'), 'status', 'parent stays a status');
        assert.equal(state.getAttribute('aria-live'), 'polite', 'parent stays polite');
        assert.equal(state.textContent, '25%', 'visible text is unchanged');
        assert.equal(value.textContent, '25%');
        assert.equal(state.querySelector('.plexistash-upload-state-message').textContent, '',
            'the polite parent carries no rapidly-changing live text');
    } finally {
        handle.destroy?.();
    }
});

test('progress ticks update the timer child but not the parent live text', () => {
    bindGlobals();
    const handle = createUploadTaskRow(uploadingTask(10));
    try {
        const state = handle.element.querySelector('.plexistash-upload-state');
        const value = state.querySelector('.plexistash-upload-state-value');
        const message = state.querySelector('.plexistash-upload-state-message');
        const liveBefore = message.textContent;
        handle.update(uploadingTask(11));
        handle.update(uploadingTask(12));
        assert.equal(value.textContent, '12%', 'timer child follows the percent');
        assert.equal(state.textContent, '12%', 'visible percent still renders');
        assert.equal(message.textContent, liveBefore, 'stable live text does not re-announce each tick');
        assert.equal(state.getAttribute('aria-live'), 'polite');
        assert.equal(value.getAttribute('aria-live'), 'off');
    } finally {
        handle.destroy?.();
    }
});

test('failure still announces assertively with verbatim error text', () => {
    bindGlobals();
    const handle = createUploadTaskRow(uploadingTask(40));
    try {
        handle.update({ ...uploadingTask(40), status: UPLOAD_STATUS.failed, error: 'offline' });
        const state = handle.element.querySelector('.plexistash-upload-state');
        assert.equal(state.getAttribute('role'), 'alert');
        assert.equal(state.getAttribute('aria-live'), 'assertive');
        assert.equal(state.textContent, 'offline', 'error copy stays verbatim');
        assert.equal(state.querySelector('.plexistash-upload-state-value').textContent, '',
            'no stale percent remains in the timer child after failure');
    } finally {
        handle.destroy?.();
    }
});
