/**
 * Regression: a validation error is an error, so its live region must be
 * assertive. createValidatedField() rendered the inline error with
 * role="alert" (implicitly assertive) but then explicitly set
 * aria-live="polite", which overrides that implicit urgency. Screen-reader
 * users therefore only heard the failure after whatever they were currently
 * reading - the same misapplied urgency as an assertive warning, reversed.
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

const { createValidatedInput } = await import('../../src/js/ui/validated-fields.js');

test('validation errors are assertive, not polite status messages', () => {
    // Re-bind the globals inside the test: when several UI test files load
    // together each creates its own happy-dom Window at module top level, so
    // the last one wins and a stale document can otherwise be observed here.
    globalThis.window = window;
    globalThis.document = window.document;

    const field = createValidatedInput({ name: 'code' });
    try {
        const errorElement = field.errorElement;
        assert.equal(errorElement.getAttribute('role'), 'alert',
            'the error region is an alert');
        assert.equal(errorElement.getAttribute('aria-live'), 'assertive',
            'an explicit polite aria-live must not downgrade role=alert');
    } finally {
        field.destroy();
    }
});

test('the assertive policy leaves caller-supplied (localizable) copy untouched', () => {
    globalThis.window = window;
    globalThis.document = window.document;

    // Validation messages are supplied by the caller (the i18n layer), never
    // translated or rewritten here. Making the region assertive must not alter
    // the message text or the aria-invalid wiring.
    const localized = 'Ce champ est obligatoire.';
    const field = createValidatedInput({ name: 'required-field', validators: [() => localized] });
    try {
        assert.equal(field.validate(), false, 'validator rejects the value');
        assert.equal(field.errorElement.textContent, localized, 'message is verbatim');
        assert.equal(field.control.getAttribute('aria-invalid'), 'true',
            'invalid state is still exposed');
        assert.equal(field.errorElement.getAttribute('role'), 'alert');
        assert.equal(field.errorElement.getAttribute('aria-live'), 'assertive');
    } finally {
        field.destroy();
    }
});
