/**
 * Dedupe regression for the action-toast manager.
 *
 * ui/toast.js and settings/utils.js collapse a live identical message+type
 * toast and toast-center.js collapses identical assertive announcements, but
 * ui/toast-manager.js (Undo/Retry action toasts, each node itself a live
 * region) stacked a fresh node per repeat. A retry loop therefore flooded
 * the stack and re-announced the same failure. Identical live message+type+
 * action label must collapse onto one toast: newest callback wins, the
 * auto-dismiss clock restarts from the latest hit (without arming under
 * hover/focus), polite repeats flip a zero-width space to re-announce, and
 * error repeats stay silent. Assertions stay scalar only.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-manager.js');

const managers = [];

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    managers.forEach((manager) => manager.destroy());
    managers.length = 0;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options) {
    const manager = createToastManager(options);
    managers.push(manager);
    return manager;
}

const tick = (ms) => mock.timers.tick(ms);

test('rapid identical action toasts collapse into one and the newest callback wins', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const seen = [];
    const first = manager.show({
        message: 'Message deleted', type: 'success', actionLabel: 'Undo',
        onAction: (id) => seen.push(['first', id]),
    });
    const second = manager.show({
        message: 'Message deleted', type: 'success', actionLabel: 'Undo',
        onAction: (id) => seen.push(['second', id]),
    });

    assert.equal(manager.size, 1, 'identical repeats must not stack');
    assert.equal(second.id, first.id, 'the repeat returns the live toast');
    assert.ok(second.element === first.element, 'the repeat reuses the live node');
    const text = first.element.querySelector('.pcx-toast-message');
    assert.equal(text.textContent, 'Message deleted\u200b',
        'a polite repeat flips a zero-width space so the live region re-announces');

    first.element.querySelector('.pcx-toast-action').click();
    assert.deepEqual(seen, [['second', first.id]],
        'the newest onAction fires, not the stale first one');
    assert.equal(manager.size, 0);
});

test('distinct message, type or action label are never deduped', () => {
    const manager = makeManager({ defaultDuration: 0 });
    manager.show({ message: 'Saved', type: 'success', actionLabel: 'Undo', onAction() {} });
    manager.show({ message: 'Saved', type: 'error', actionLabel: 'Undo', onAction() {} });
    manager.show({ message: 'Saved', type: 'success', actionLabel: 'Retry', onAction() {} });
    manager.show({ message: 'Other', type: 'success', actionLabel: 'Undo', onAction() {} });

    assert.equal(manager.size, 4, 'only identical message+type+label pairs collapse');
});

test('a repeat restarts the clock and errors stay deduped without re-announcing', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const first = manager.show({
        message: 'Upload failed', type: 'error', actionLabel: 'Retry',
        onAction() {}, duration: 100,
    });
    tick(90);
    const second = manager.show({
        message: 'Upload failed', type: 'error', actionLabel: 'Retry',
        onAction() {}, duration: 100,
    });

    assert.equal(second.id, first.id);
    assert.equal(first.element.querySelector('.pcx-toast-message').textContent, 'Upload failed',
        'an error repeat does not flip text or re-announce assertively');
    tick(90);
    assert.equal(manager.size, 1, 'still visible: the timer restarted from the repeat');
    tick(10);
    assert.equal(manager.size, 0, 'dismisses one full duration after the latest hit');
});

test('a repeat while hovered does not arm the auto-dismiss timer', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const first = manager.show({
        message: 'Sync failed', type: 'info', actionLabel: 'Retry',
        onAction() {}, duration: 100,
    });
    first.element.dispatchEvent(new window.Event('mouseenter'));
    const second = manager.show({
        message: 'Sync failed', type: 'info', actionLabel: 'Retry',
        onAction() {}, duration: 100,
    });

    assert.equal(second.id, first.id);
    tick(10000);
    assert.equal(manager.size, 1, 'hovered toast survives its nominal lifetime after a repeat');

    first.element.dispatchEvent(new window.Event('mouseleave'));
    tick(99);
    assert.equal(manager.size, 1, 'resume restarts the full delay');
    tick(1);
    assert.equal(manager.size, 0, 'dismiss resumes on mouseleave');
});

test('update() renames the dedupe key so the old message is fresh again', () => {
    const manager = makeManager({ defaultDuration: 0 });
    const toast = manager.show({
        message: 'Working', type: 'info', actionLabel: 'Retry', onAction() {},
    });
    toast.update('Renamed');

    const renamed = manager.show({
        message: 'Renamed', type: 'info', actionLabel: 'Retry', onAction() {},
    });
    assert.equal(renamed.id, toast.id, 'the renamed message dedupes against the live toast');
    assert.equal(manager.size, 1);

    const fresh = manager.show({
        message: 'Working', type: 'info', actionLabel: 'Retry', onAction() {},
    });
    assert.notEqual(fresh.id, toast.id, 'the pre-rename message no longer matches');
    assert.equal(manager.size, 2);
});
