import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const {
    BULK_ACTIONS,
    renderBulkActionBar,
    runBulkAction,
} = await import('../../src/js/suite/launcher/bulk-actions.js');

test('bulk action definitions include move/share/tag/export', () => {
    const ids = BULK_ACTIONS.map((a) => a.id);
    for (const required of ['move', 'share', 'tag', 'export', 'pin', 'delete', 'download']) {
        assert.ok(ids.includes(required), `missing ${required}`);
    }
});

test('renderBulkActionBar reflects count and dispatches action ids', () => {
    const window = new Window();
    globalThis.document = window.document;
    const seen = [];
    const bar = renderBulkActionBar({ count: 3, onAction: (id) => seen.push(id) });
    assert.equal(bar.hidden, false);
    assert.match(bar.querySelector('[data-bulk-count]').textContent, /3 selected/);
    const move = bar.querySelector('[data-action="move"]');
    move.click();
    bar.querySelector('[data-action="tag"]').click();
    assert.deepEqual(seen, ['move', 'tag']);
    assert.equal(renderBulkActionBar({ count: 0 }).hidden, true);
});

test('tag merge is idempotent and updates every selected item', async () => {
    const calls = [];
    const result = await runBulkAction('tag', {
        selected: [{ id: 1, tags: ['a'] }, { id: 2 }],
        deps: { updateStashItem: (id, body) => { calls.push([id, body]); return {}; } },
        prompt: () => 'a',
        toast: () => {},
    });
    assert.equal(result.handled, true);
    assert.equal(result.changed, true);
    assert.deepEqual(calls, [[1, { tags: ['a'] }], [2, { tags: ['a'] }]]);
});

test('move and share use the injected mutators', async () => {
    const moved = [];
    const shared = [];
    await runBulkAction('move', {
        selected: [{ id: 'x' }],
        deps: { updateStashItem: (id, body) => { moved.push([id, body]); return {}; } },
        prompt: () => 'col-7',
        toast: () => {},
    });
    assert.deepEqual(moved, [['x', { collection_id: 'col-7' }]]);
    await runBulkAction('share', {
        selected: [{ id: 'x' }],
        deps: { grantStashItem: (id, body) => { shared.push([id, body]); return {}; } },
        prompt: () => 'user-9',
        toast: () => {},
    });
    assert.deepEqual(shared, [['x', { principal_id: 'user-9', permission: 'read' }]]);
});

test('export downloads each item and reports failures', async () => {
    const downloaded = [];
    const toasts = [];
    const result = await runBulkAction('export', {
        selected: [{ id: 1 }, { id: 2 }],
        deps: { downloadStashItem: async (item) => { downloaded.push(item.id); return true; } },
        toast: (message, type) => toasts.push([message, type]),
    });
    assert.equal(result.changed, false);
    assert.deepEqual(downloaded, [1, 2]);
    assert.equal(toasts[0][1], 'success');

    const failed = await runBulkAction('export', {
        selected: [{ id: 1 }],
        deps: { downloadStashItem: async () => ({ error: { message: 'denied' } }) },
        toast: (message, type) => toasts.push([message, type]),
    });
    assert.equal(failed.handled, true);
    assert.equal(toasts.at(-1)[1], 'error');
});

test('cancelling a prompt makes no changes; unhandled actions are reported', async () => {
    const calls = [];
    const cancelled = await runBulkAction('tag', {
        selected: [{ id: 1 }],
        deps: { updateStashItem: (...args) => calls.push(args) },
        prompt: () => null,
        toast: () => {},
    });
    assert.equal(cancelled.changed, false);
    assert.equal(calls.length, 0);
    const other = await runBulkAction('pin', { selected: [{ id: 1 }] });
    assert.equal(other.handled, false);
});
