/**
 * Repeated-message regression for the promise-backed toast manager.
 *
 * `ui/toast-center.js` announces every message through its dedicated
 * `#toast-announcer` live region. Re-showing a toast with an existing id used
 * to update the visual node and timer but never touched the announcer, so a
 * repeated (or changed) message was silent for screen readers. Assertions stay
 * scalar/attribute-only: no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const { createToastManager } = await import('../../src/js/ui/toast-center.js');

function makeManager() {
    const container = window.document.createElement('div');
    const announcer = window.document.createElement('div');
    window.document.body.append(container, announcer);
    return createToastManager({ doc: window.document, container, announcer });
}

test('re-showing the same toast id and message re-announces', () => {
    const manager = makeManager();
    manager.show('Copied!', { id: 'copy', type: 'success', duration: 0 });
    const before = manager.announcer.textContent;
    assert.ok(before.includes('Copied!'));

    manager.show('Copied!', { id: 'copy', type: 'success', duration: 0 });
    const after = manager.announcer.textContent;

    assert.equal(manager.getToasts().length, 1, 'dedupe by id still holds');
    assert.notEqual(after, before, 'announcer text changes so AT re-announces');
    assert.ok(after.includes('Copied!'), 'the message is preserved');
    assert.equal(manager.announcer.getAttribute('aria-live'), 'polite');
    manager.clear();
});

test('re-showing with a changed message announces the new text', () => {
    const manager = makeManager();
    manager.show('Working', { id: 'job', duration: 0 });
    manager.show('Done', { id: 'job', type: 'success', duration: 0 });
    assert.ok(manager.announcer.textContent.includes('Done'), 'the updated message is announced');
    assert.equal(manager.getToasts().length, 1);
    manager.clear();
});

test('re-showing an error flips the announcer to assertive and re-announces', () => {
    const manager = makeManager();
    manager.show('Saved', { id: 'job', type: 'success', duration: 0 });
    const before = manager.announcer.textContent;
    manager.show('Saved', { id: 'job', type: 'error', duration: 0 });
    assert.notEqual(manager.announcer.textContent, before, 'the repeat is announced');
    assert.equal(manager.announcer.getAttribute('role'), 'alert');
    assert.equal(manager.announcer.getAttribute('aria-live'), 'assertive');
    assert.ok(manager.announcer.textContent.includes('Saved'));
    manager.clear();
});
