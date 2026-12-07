import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    runBulkItems,
    retryFailed,
    summarize,
    renderBulkProgress,
    renderFailedItems,
} = await import('../../src/js/suite/launcher/bulk-progress.js');

test('runBulkItems reports progress after each item and collects outcomes', async () => {
    const progress = [];
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const result = await runBulkItems(items, async (item) => (
        item.id === 2 ? { error: { message: 'denied' } } : { ok: true }
    ), { onProgress: (p) => progress.push(p), labelOf: (item) => `Item ${item.id}` });
    assert.equal(result.total, 3);
    assert.equal(result.succeeded.length, 2);
    assert.equal(result.failed.length, 1);
    assert.equal(result.done, true);
    assert.deepEqual(progress.map((p) => p.completed), [1, 2, 3]);
    assert.deepEqual(progress.map((p) => p.failed), [0, 1, 1]);
    assert.equal(result.failed[0].label, 'Item 2');
    assert.equal(result.failed[0].error, 'denied');
});

test('runBulkItems treats thrown errors and false as failures', async () => {
    const result = await runBulkItems([1, 2, 3], (item) => {
        if (item === 1) return false;
        if (item === 2) throw new Error('boom');
        return true;
    });
    assert.equal(result.succeeded.length, 1);
    assert.equal(result.failed.length, 2);
    assert.equal(result.failed[0].error, 'Operation failed');
    assert.equal(result.failed[1].error, 'boom');
});

test('retryFailed re-runs only failures and merges successes', async () => {
    const first = await runBulkItems([1, 2, 3], async (item) => (
        item === 2 ? { error: 'nope' } : true
    ));
    const attempts = [];
    const second = await retryFailed(first, async (item) => {
        attempts.push(item);
        return item === 2 ? { error: 'still no' } : true;
    });
    assert.deepEqual(attempts, [2], 'only the failed item is retried');
    assert.equal(second.total, 3);
    assert.equal(second.succeeded.length, 2, 'keeps earlier successes');
    assert.equal(second.failed.length, 1);
    assert.equal(second.retried, 1);

    const third = await retryFailed(second, async () => true);
    assert.equal(third.succeeded.length, 3);
    assert.equal(third.failed.length, 0);
});

test('summarize reports completeness and total success', () => {
    assert.deepEqual(summarize({ total: 3, succeeded: [1, 2], failed: [] }), {
        total: 3, succeeded: 2, failed: 0, complete: false, allSucceeded: false,
    });
    assert.deepEqual(summarize({ total: 2, succeeded: [1, 2], failed: [] }), {
        total: 2, succeeded: 2, failed: 0, complete: true, allSucceeded: true,
    });
    assert.equal(summarize().complete, true);
});

test('renderBulkProgress exposes a progressbar, live status and retry CTA', () => {
    const window = new Window();
    globalThis.document = window.document;
    let retried = 0;
    const panel = renderBulkProgress({ total: 4, completed: 2, failed: 1 }, {
        onRetry: () => { retried += 1; },
    });
    const bar = panel.querySelector('[role="progressbar"]');
    assert.equal(bar.getAttribute('aria-label'), 'Bulk operation progress');
    assert.equal(bar.getAttribute('aria-valuetext'), '2 of 4 processed');
    assert.equal(bar.getAttribute('aria-valuenow'), '2');
    assert.equal(bar.getAttribute('aria-valuemax'), '4');
    assert.equal(panel.querySelector('[aria-live]').getAttribute('role'), 'status');
    assert.match(panel.querySelector('.plexisuite-bulk-progress-status').textContent, /1 failed/);
    panel.querySelector('.plexisuite-bulk-retry').click();
    assert.equal(retried, 1);
    const clean = renderBulkProgress({ total: 2, completed: 2, failed: 0 });
    assert.equal(clean.querySelector('.plexisuite-bulk-retry'), null);
});

test('renderFailedItems lists failures with per-item retry buttons', () => {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const list = renderFailedItems({
        failed: [{ item: { id: 7 }, label: 'Doc', error: 'locked' }],
    }, { onRetryItem: (item) => seen.push(item.id) });
    assert.match(list.querySelector('li').textContent, /Doc: locked/);
    const button = list.querySelector('button');
    assert.equal(button.getAttribute('aria-label'), 'Retry Doc');
    button.click();
    assert.deepEqual(seen, [7]);
});
