import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { createToastManager, showToast, TOAST_PRIORITY } = await import('../../src/js/ui/toast-center.js');

function makeManager(options = {}) {
    const container = window.document.createElement('div');
    const announcer = window.document.createElement('div');
    window.document.body.append(container, announcer);
    return createToastManager({
        doc: window.document,
        container,
        announcer,
        ...options,
    });
}

test('show creates an accessible toast and announces its message', () => {
    const manager = makeManager();
    const handle = manager.show('Saved', { type: 'success' });
    assert.equal(handle.element.getAttribute('role'), 'status');
    assert.equal(handle.element.getAttribute('aria-live'), 'polite');
    assert.ok(handle.element.classList.contains('pcx-toast--success'));
    assert.equal(handle.element.querySelector('.pcx-toast-message').textContent, 'Saved');
    assert.ok(manager.announcer.textContent.includes('Saved'));

    const failure = manager.error('Nope');
    assert.equal(failure.element.getAttribute('role'), 'alert');
    assert.equal(failure.element.getAttribute('aria-live'), 'assertive');
    assert.ok(manager.announcer.textContent.includes('Nope'));
    manager.clear();
});

test('showToast remains a working one-shot helper returning a handle', () => {
    const container = window.document.getElementById('toast-container');
    const handle = showToast('Legacy call', 'warning');
    assert.ok(container);
    assert.ok(handle.id.startsWith('pcx-toast-'));
    assert.ok(container.querySelector('.pcx-toast--warning'));
    handle.dismiss();
});

test('toasts deduplicate by id and update in place', () => {
    const manager = makeManager();
    const first = manager.show('One', { id: 'job', duration: 0 });
    const second = manager.show('Two', { id: 'job', type: 'success', duration: 0 });
    assert.equal(first.id, second.id);
    assert.deepEqual(manager.getToasts(), ['job']);
    assert.equal(first.message, 'Two');
    assert.ok(first.element.classList.contains('pcx-toast--success'));
    manager.clear();
});

test('priority stacking evicts the lowest-priority toast and orders by priority', () => {
    const manager = makeManager({ maxVisible: 2 });
    manager.show('low', { priority: TOAST_PRIORITY.low, duration: 0 });
    manager.show('normal', { priority: 'normal', duration: 0 });
    const high = manager.show('high', { priority: 'high', duration: 0 });

    const remaining = manager.getToasts();
    assert.equal(remaining.length, 2);
    assert.equal(remaining.includes(high.id), true);
    assert.equal(manager.dismiss('low-priority-missing'), false);
    const order = Array.from(manager.element.children)
        .filter((el) => !el.classList.contains('is-leaving'))
        .map((el) => el.querySelector('.pcx-toast-message').textContent);
    assert.deepEqual(order, ['high', 'normal'], 'higher priority renders first');
    manager.clear();
});

test('promise toast tracks resolution and rejection with matching messages', async () => {
    const manager = makeManager();

    const ok = manager.promise(Promise.resolve({ n: 7 }), {
        pending: 'Loading',
        success: (result) => `Got ${result.n}`,
    });
    assert.equal(ok.toast.message, 'Loading');
    assert.deepEqual(await ok, { n: 7 });
    assert.equal(ok.toast.message, 'Got 7');
    assert.ok(ok.toast.element.classList.contains('pcx-toast--success'));

    const failed = manager.promise(Promise.reject(new Error('boom')), {
        pending: 'Working',
        error: (error) => error.message,
    });
    await assert.rejects(failed, /boom/);
    assert.equal(failed.toast.message, 'boom');
    assert.ok(failed.toast.element.classList.contains('pcx-toast--error'));
    manager.clear();
});

test('progress toast exposes a progressbar and finish/fail settle it', () => {
    const manager = makeManager();
    const progress = manager.progress({ message: 'Uploading', value: 10 });
    const bar = progress.element.querySelector('[role="progressbar"]');
    assert.ok(bar);
    assert.equal(bar.getAttribute('aria-valuenow'), '10');
    assert.equal(bar.getAttribute('aria-valuemin'), '0');
    assert.equal(bar.getAttribute('aria-valuemax'), '100');

    progress.setProgress(250, 'Halfway');
    assert.equal(bar.getAttribute('aria-valuenow'), '100', 'progress is clamped');
    progress.setProgress(50, 'Halfway');
    assert.equal(bar.getAttribute('aria-valuenow'), '50');
    assert.equal(progress.message, 'Halfway');

    progress.finish('Uploaded');
    assert.equal(bar.getAttribute('aria-valuenow'), '100');
    assert.ok(progress.element.classList.contains('pcx-toast--success'));

    const failing = manager.progress({ message: 'Syncing' });
    failing.fail('Sync failed');
    assert.ok(failing.element.classList.contains('pcx-toast--error'));
    manager.clear();
});

test('dismiss resolves the done promise and clear empties the manager', async () => {
    const manager = makeManager();
    const handle = manager.show('Bye', { duration: 0 });
    handle.dismiss('closed');
    assert.equal(await handle.done, 'closed');
    assert.deepEqual(manager.getToasts(), []);
    manager.show('Another', { duration: 0 });
    manager.clear();
    assert.deepEqual(manager.getToasts(), []);
});
