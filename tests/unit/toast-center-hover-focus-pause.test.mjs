/**
 * Hover/focus pause regression for the promise-backed toast center.
 *
 * toast-center.js cleared its auto-dismiss timer on mouseenter/focusin but
 * re-armed it unconditionally on mouseleave/focusout. A pointer leaving a
 * toast that still contained keyboard focus therefore restarted the clock and
 * removed the focused node mid-interaction (WCAG 2.2.1), unlike ui/toast.js,
 * ui/toast-manager.js and settings/utils.js, which track the two pause sources
 * separately. Assertions stay scalar/deepEqual on ids only: no DOM deep-diff.
 */
import test, { afterEach, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-center.js');

const managers = [];

beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout'] });
});

afterEach(() => {
    mock.timers.reset();
    managers.forEach((manager) => manager.clear());
    managers.length = 0;
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makeManager(options = {}) {
    const container = window.document.createElement('div');
    const announcer = window.document.createElement('div');
    window.document.body.append(container, announcer);
    const manager = createToastManager({
        doc: window.document,
        container,
        announcer,
        ...options,
    });
    managers.push(manager);
    return manager;
}

const tick = (ms) => mock.timers.tick(ms);
const mouse = (type) => new window.Event(type);

test('hover pauses auto-dismiss and mouseleave resumes it', () => {
    const manager = makeManager();
    const handle = manager.show('Saved', { duration: 1000 });

    handle.element.dispatchEvent(mouse('mouseenter'));
    tick(10000);
    assert.deepEqual(manager.getToasts(), [handle.id], 'hovered toast is not auto-dismissed');

    handle.element.dispatchEvent(mouse('mouseleave'));
    tick(999);
    assert.deepEqual(manager.getToasts(), [handle.id], 'resume restarts the full delay');
    tick(1);
    assert.deepEqual(manager.getToasts(), [], 'dismiss resumes on mouseleave');
});

test('mouseleave does not resume the clock while the toast still contains focus', () => {
    const manager = makeManager();
    const handle = manager.show('Upload failed', { type: 'error', duration: 1000 });
    const close = handle.element.querySelector('.pcx-toast-close');
    assert.ok(close, 'close button exists');

    close.focus();
    assert.equal(document.activeElement === close, true);
    tick(10000);
    assert.deepEqual(manager.getToasts(), [handle.id], 'focused toast is not dismissed mid-tab');

    // Pointer leaving must not resume the clock while keyboard focus remains.
    handle.element.dispatchEvent(mouse('mouseenter'));
    handle.element.dispatchEvent(mouse('mouseleave'));
    tick(10000);
    assert.deepEqual(manager.getToasts(), [handle.id], 'mouseleave does not resume while focus is inside');

    close.blur();
    tick(1000);
    assert.deepEqual(manager.getToasts(), [], 'dismiss resumes once focus and hover are gone');
});

test('a dismissed toast cannot be re-armed by a late mouseleave', () => {
    const manager = makeManager();
    const handle = manager.show('Saved', { duration: 1000 });

    handle.dismiss();
    assert.deepEqual(manager.getToasts(), []);
    // The node lingers through its 200ms fade; a pointer event in that window
    // must not arm a timer for an entry the manager already dropped.
    handle.element.dispatchEvent(mouse('mouseenter'));
    handle.element.dispatchEvent(mouse('mouseleave'));
    tick(10000);
    assert.deepEqual(manager.getToasts(), []);
    assert.equal(handle.element.isConnected, false, 'faded node is gone');
});
