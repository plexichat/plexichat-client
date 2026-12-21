/**
 * Offline-queue keyboard focus retention.
 *
 * refresh() rebuilds every row whenever the pending set changes (the 15s poll
 * tick, a connection transition, or the Retry button that was just activated
 * flipping its row to is-retrying). Replacing the list contents detaches the
 * focused Retry button, so keyboard focus fell back to <body> and the user lost
 * their place in the queue. Focus on a row control must survive the rebuild,
 * and when the focused operation leaves the queue focus must land on the
 * named queue region instead of <body>.
 *
 * happy-dom is used only for its focus()/activeElement bookkeeping; assertions
 * are scalar identity checks, never DOM deep-diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({ items: [] }),
});

const { OperationQueue, renderOfflineQueue } = await import(
    '../../src/js/suite/apps/plexisum/workspace/realtime.js'
);

function mount() {
    const queue = new OperationQueue({ now: () => 0 });
    queue.enqueue({ id: 'op-1', type: 'set_cell', payload: {} });
    queue.enqueue({ id: 'op-2', type: 'sum_op', payload: {} });
    queue.markFailed('op-1', new Error('socket closed'));
    const panel = renderOfflineQueue({ queue });
    document.body.appendChild(panel);
    panel.refresh();
    return { queue, panel };
}

test('focus on a queued operation Retry survives the row rebuild', () => {
    const { queue, panel } = mount();
    const first = panel.querySelector('.poff-item[data-id="op-1"] .poff-retry-one');
    assert.ok(first, 'op-1 has a Retry control');
    first.focus();
    assert.equal(document.activeElement === first, true, 'the Retry control holds focus');

    // Activating Retry marks the entry retrying, which changes the render key
    // and rebuilds the row while the operation is still pending.
    queue.markRetrying('op-1');
    panel.refresh();

    const rebuilt = panel.querySelector('.poff-item[data-id="op-1"] .poff-retry-one');
    assert.equal(rebuilt === first, false, 'the row was rebuilt');
    assert.equal(
        document.activeElement === rebuilt,
        true,
        'focus follows the same operation instead of dropping to <body>',
    );
});

test('focus falls back to the named queue region when the row leaves', () => {
    const { queue, panel } = mount();
    panel.querySelector('.poff-item[data-id="op-1"] .poff-retry-one').focus();

    queue.markDone('op-1');
    panel.refresh();

    assert.equal(panel.querySelector('.poff-item[data-id="op-1"]') === null, true, 'row is gone');
    assert.equal(
        document.activeElement === panel.querySelector('.poff-list'),
        true,
        'focus lands on the named scroll region, not <body>',
    );
});
