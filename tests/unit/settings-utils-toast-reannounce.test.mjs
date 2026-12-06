/**
 * Repeated-message regression for the settings surface toast helper.
 *
 * `settings/utils.js` ships a separate copy of the one-shot toast helper used
 * by the settings surface. It must not lag behind the canonical ui/toast.js
 * re-announce fix (70867614): collapsing a duplicate success toast must still
 * mutate the live region so assistive tech speaks a second "Saved"/"Copied!".
 * Assertions stay scalar/attribute-only: no DOM deep-diff.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/settings/utils.js');

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function liveToasts() {
    const container = document.getElementById('toast-container');
    return container ? Array.from(container.querySelectorAll('.toast')) : [];
}

test('a repeated settings success re-announces politely instead of silently no-op', () => {
    showToast('Appearance saved', 'success');
    const toast = liveToasts()[0];
    assert.equal(toast.getAttribute('role'), 'status');
    assert.equal(toast.getAttribute('aria-live'), 'polite');

    const before = toast.textContent;
    showToast('Appearance saved', 'success');
    const after = liveToasts()[0].textContent;

    assert.equal(liveToasts().length, 1, 'no duplicate node is stacked');
    assert.notEqual(after, before, 'the live region text mutates so AT re-announces');
    assert.ok(after.startsWith('Appearance saved'), 'the message text is preserved');
    assert.equal(liveToasts()[0].getAttribute('aria-live'), 'polite');
});

test('a third identical settings success re-announces again', () => {
    showToast('Copied', 'success');
    const first = liveToasts()[0].textContent;
    showToast('Copied', 'success');
    const second = liveToasts()[0].textContent;
    showToast('Copied', 'success');
    const third = liveToasts()[0].textContent;

    assert.equal(liveToasts().length, 1);
    assert.notEqual(second, first, 'the second copy changes the region');
    assert.notEqual(third, second, 'the third copy changes the region again');
    assert.equal(third, first, 'the zero-width-space flip returns to the base text');
});

test('identical settings errors stay deduped so asserts do not storm', () => {
    showToast('Failed to save', 'error');
    const toast = liveToasts()[0];
    assert.equal(toast.getAttribute('aria-live'), 'assertive');
    const before = toast.textContent;

    showToast('Failed to save', 'error');

    assert.equal(liveToasts().length, 1);
    assert.equal(liveToasts()[0].textContent, before, 'no assertive re-announcement storm');
});
