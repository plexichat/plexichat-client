/**
 * Regression: role="alert" is implicitly assertive, but showPrompt()
 * (ui/prompt.js) and confirmWithInput() (ui/dialog-stack.js) explicitly set
 * aria-live="polite" on their error regions, overriding that urgency. This is
 * the same downgrade that was already fixed in ui/validated-fields.js (pinned
 * by validated-field-error-aria-policy.test.mjs): a validation failure is an
 * error, so it must not be queued behind other speech as a status message.
 *
 * Assertions stay scalar/attribute only on purpose: no deep-diffing of
 * happy-dom nodes (see scripts/run-node-test.mjs for why that is dangerous).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { showPrompt } = await import('../../src/js/ui/prompt.js');
const { confirmWithInput } = await import('../../src/js/ui/dialog-stack.js');

function rebind() {
    // Several UI test files each create their own happy-dom Window at module
    // scope, so the last one loaded wins; rebind here before touching the DOM.
    globalThis.window = window;
    globalThis.document = window.document;
    document.body.innerHTML = '';
}

test('prompt validation errors keep role=alert assertive', () => {
    rebind();
    const pending = showPrompt({ title: 'Age', validate: () => 'Numbers only' });
    try {
        const error = document.querySelector('.pcx-prompt-error');
        assert.ok(error, 'the prompt error region is rendered');
        assert.equal(error.getAttribute('role'), 'alert');
        assert.equal(error.getAttribute('aria-live'), 'assertive',
            'an explicit polite aria-live must not downgrade role=alert');
    } finally {
        pending.dialog.close(null);
    }
});

test('confirm-with-input validation errors keep role=alert assertive', () => {
    rebind();
    const pending = confirmWithInput({ title: 'Name', required: true });
    try {
        const error = document.querySelector('.pcx-dialog-input-error');
        assert.ok(error, 'the confirm dialog error region is rendered');
        assert.equal(error.getAttribute('role'), 'alert');
        assert.equal(error.getAttribute('aria-live'), 'assertive',
            'an explicit polite aria-live must not downgrade role=alert');
    } finally {
        pending.dialog.close(undefined);
    }
});
