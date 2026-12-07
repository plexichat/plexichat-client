/**
 * Regression: only errors may use an assertive live policy.
 *
 * The action-toast manager treated `warning` as urgent alongside `error`, so a
 * routine advisory (e.g. "storage nearly full") was rendered as role=alert /
 * aria-live=assertive and pre-empted whatever a screen-reader user was hearing.
 * Every other toast surface (ui/toast.js, settings/utils.js, toast-center.js)
 * keeps warnings polite/status. The action manager must match that policy:
 * warnings are advisory, errors interrupt.
 *
 * Assertions stay scalar/boolean on purpose: no deep-diffing of happy-dom
 * nodes (see scripts/run-node-test.mjs for why that is dangerous here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createToastManager } = await import('../../src/js/ui/toast-manager.js');

test('warnings are polite status messages; only errors are assertive alerts', () => {
    // Re-bind the globals inside the test: when several toast test files are
    // loaded together they each create their own happy-dom Window at module
    // top level, so the last one wins and a stale document can otherwise be
    // observed by this file's assertions.
    globalThis.window = window;
    globalThis.document = window.document;

    // defaultDuration 0 => no timers, so no fake-timer plumbing is needed.
    const manager = createToastManager({ defaultDuration: 0 });
    try {
        const warning = manager.show({ message: 'Storage nearly full', type: 'warning' });
        assert.equal(warning.element.getAttribute('role'), 'status',
            'warnings are advisory status messages, not alerts');
        assert.equal(warning.element.getAttribute('aria-live'), 'polite',
            'warnings must not interrupt screen-reader users');

        const error = manager.show({ message: 'Upload failed', type: 'error' });
        assert.equal(error.element.getAttribute('role'), 'alert',
            'errors remain assertive alerts');
        assert.equal(error.element.getAttribute('aria-live'), 'assertive',
            'errors still interrupt');
    } finally {
        manager.destroy();
        while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
    }
});
