/**
 * Feedback regression for the one-shot toast helper.
 *
 * A retry loop or a burst of gateway events can surface the *same* error many
 * times within a second. Before this fix every call appended a fresh assertive
 * node, so up to eight copies of one message stacked on screen and screen
 * readers announced the identical failure again and again. Identical, still
 * live messages/types must collapse into a single toast whose timer restarts
 * from the latest occurrence.
 *
 * Assertions stay scalar/boolean on purpose: no deep-diffing of happy-dom
 * nodes (see scripts/run-node-test.mjs for why that is dangerous here).
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/ui/toast.js');

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    // Drain every live toast (and its fade timer) so the helper's module-level
    // tracking array is empty before the next test; reset() alone leaves stale
    // entries behind and would make dedupe match a node from a previous test.
    mock.timers.tick(20000);
    mock.timers.reset();
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function liveCount() {
    const container = document.getElementById('toast-container');
    return container ? container.querySelectorAll('.toast').length : 0;
}

test('rapid identical errors collapse into one toast instead of stacking', () => {
    for (let i = 0; i < 6; i += 1) showToast('Gateway timeout — please retry', 'error');

    assert.equal(liveCount(), 1, 'six identical rapid errors must not stack as six nodes');
    const toast = document.getElementById('toast-container').lastElementChild;
    assert.equal(toast.textContent, 'Gateway timeout — please retry', 'the surviving toast keeps the message');
    assert.equal(toast.getAttribute('aria-live'), 'assertive', 'it stays an assertive error announcement');
});

test('a repeat restarts the read window instead of leaving the old timer to expire it', () => {
    showToast('Database locked — retrying', 'error');
    mock.timers.tick(7000); // 7s of the 8s error lifetime have elapsed
    showToast('Database locked — retrying', 'error');

    mock.timers.tick(2000); // 9s after the first, only 2s after the repeat
    assert.equal(liveCount(), 1, 'the repeated error is still visible: its timer restarted');

    mock.timers.tick(6000); // 8s after the repeat
    assert.equal(liveCount(), 1, 'still in the 300ms fade window');

    mock.timers.tick(400);
    assert.equal(liveCount(), 0, 'the deduped toast eventually dismisses');
});

test('distinct messages and types are never deduped', () => {
    showToast('Gateway timeout — please retry', 'error');
    showToast('Gateway timeout — please retry', 'warning');
    showToast('Saved', 'success');

    assert.equal(liveCount(), 3, 'only identical message+type pairs collapse');
});

test('the same message can be shown again once the earlier toast has expired', () => {
    showToast('Session expired — sign in again', 'error');
    mock.timers.tick(8000);
    mock.timers.tick(400);
    assert.equal(liveCount(), 0, 'the first toast is gone');

    showToast('Session expired — sign in again', 'error');
    assert.equal(liveCount(), 1, 'a later occurrence is a fresh toast');
});
