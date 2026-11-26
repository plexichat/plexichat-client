/**
 * Accessibility regression: error toasts must not vanish before their message
 * can be read. Error text can carry tokens, ids or URLs, and is announced
 * assertively, so screen-reader users need considerably longer than the old
 * blanket 3s lifetime to consume it (WCAG 2.2.1 Timing Adjustable).
 *
 * Assertions stay scalar/boolean on purpose: no deep-diffing of happy-dom
 * nodes (see scripts/run-node-test.mjs for why that is dangerous here).
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showToast } = await import('../../src/js/ui/toast.js');

function lastToast() {
    const container = document.getElementById('toast-container');
    return container && container.lastElementChild;
}

function visibleToastCount() {
    const container = document.getElementById('toast-container');
    return container ? container.querySelectorAll('.toast').length : 0;
}

test('error toasts stay readable past the old 3s deadline but still auto-dismiss', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        showToast('Authentication failed. Token abc123 expired.', 'error');
        const errorToast = lastToast();
        showToast('Saved', 'success');
        const successToast = lastToast();

        // Before the fix both toasts used a 3000ms timer, so at 3.5s the error
        // has already begun fading. After the fix only the short-lived success
        // toast should be fading; the error is still fully visible.
        mock.timers.tick(3500);
        assert.equal(errorToast.style.opacity, '', 'error toast is still fully visible at 3.5s');
        assert.equal(successToast.style.opacity, '0', 'success toast still fades at 3s');

        // The extended lifetime is finite: the error fades at 8s and both
        // nodes are removed after their 300ms fade completes.
        mock.timers.tick(4500);
        assert.equal(errorToast.style.opacity, '0', 'error toast fades at 8s');
        mock.timers.tick(400);
        assert.equal(visibleToastCount(), 0, 'toasts are removed after their fade');
    } finally {
        mock.timers.reset();
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    }
});
