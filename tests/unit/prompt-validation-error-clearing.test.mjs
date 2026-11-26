// Usability regression: showPrompt() rejects a bad value with an inline error
// and aria-invalid, but kept both on screen while the user corrected the
// value. The sibling confirmWithInput() dialog already clears its error on
// edit; the prompt must do the same so a corrected field no longer reads as
// invalid to sighted or screen-reader users.
//
// Assertions stay scalar/boolean: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is dangerous here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();

const { showPrompt } = await import('../../src/js/ui/prompt.js');

test('correcting a rejected value clears the inline error and aria-invalid', async () => {
    // Several UI test files each create their own happy-dom Window at module
    // scope; rebind here so the last one loaded cannot leave a stale document.
    globalThis.window = window;
    globalThis.document = window.document;

    document.body.innerHTML = '';
    const raw = showPrompt({
        title: 'Age',
        validate: (value) => (/^\d+$/.test(value) ? null : 'Numbers only'),
    });

    try {
        const input = document.querySelector('.pcx-prompt-input');
        const errorEl = document.querySelector('.pcx-prompt-error');
        const form = document.querySelector('.pcx-prompt-form');

        input.value = 'abc';
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 0));

        assert.equal(errorEl.textContent, 'Numbers only', 'invalid value shows the inline error');
        assert.equal(input.getAttribute('aria-invalid'), 'true', 'invalid value is flagged');

        input.value = '42';
        input.dispatchEvent(new window.Event('input', { bubbles: true }));

        assert.equal(errorEl.textContent, '', 'a corrected value clears the inline error');
        assert.equal(input.hasAttribute('aria-invalid'), false,
            'a corrected value removes aria-invalid');
    } finally {
        raw.dialog.close(null);
    }
});
