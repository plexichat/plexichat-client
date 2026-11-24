/**
 * Regression: a validated form with several invalid fields moved focus to the
 * first invalid control but stayed silent about the remaining problems. Each
 * field has its own assertive inline error, yet a screen-reader user who lands
 * on the first invalid field cannot discover the other failures without
 * tabbing through the entire form. The form validator must render one
 * persistent role=alert summary that lists every current problem.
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
globalThis.HTMLElement = window.HTMLElement;

const {
    createValidatedInput,
    createFormValidator,
} = await import('../../src/js/ui/validated-fields.js');

function buildForm() {
    globalThis.window = window;
    globalThis.document = window.document;

    const form = document.createElement('form');
    const name = createValidatedInput({ name: 'name', label: 'Display name', required: true });
    const email = createValidatedInput({
        name: 'email',
        label: 'Email',
        required: true,
        validators: [(value) => (
            /^[^@]+@[^@]+$/.test(value) ? null : 'Enter a valid email'
        )],
    });
    form.append(name.element, email.element);
    document.body.appendChild(form);
    const validator = createFormValidator([name, email]);
    return { form, name, email, validator };
}

function teardown(ctx) {
    ctx.form?.remove();
    globalThis.window = window;
    globalThis.document = window.document;
}

test('a rejected submit lists every invalid field in one persistent alert summary', () => {
    const ctx = buildForm();
    try {
        ctx.email.setValue('not-an-email');
        const result = ctx.validator.validate();

        assert.equal(result.valid, false, 'the form is rejected');
        assert.equal(Object.keys(result.errors).length, 2, 'both fields failed');
        assert.ok(
            document.activeElement === ctx.name.control,
            'focus still moves to the first invalid control',
        );

        const summary = ctx.form.querySelector('.pcx-vform-summary');
        assert.ok(summary, 'a summary region is rendered inside the form');
        assert.equal(summary.getAttribute('role'), 'alert', 'the summary is an alert');
        assert.equal(summary.getAttribute('aria-live'), 'assertive',
            'the summary must not be downgraded to a polite status');
        assert.match(summary.textContent, /Display name/, 'the first field is listed');
        assert.match(summary.textContent, /This field is required\./,
            'the first field reason is listed');
        assert.match(summary.textContent, /Email/, 'the second field is listed');
        assert.match(summary.textContent, /Enter a valid email/,
            'the second field reason is listed');
    } finally {
        teardown(ctx);
    }
});

test('the summary reflects the current results without stale errors or module state', () => {
    const ctx = buildForm();
    try {
        ctx.email.setValue('bad');
        assert.equal(ctx.validator.validate().valid, false);
        const summary = ctx.form.querySelector('.pcx-vform-summary');
        assert.ok(summary);

        ctx.name.setValue('Ada');
        ctx.email.setValue('ada@example.com');
        assert.equal(ctx.validator.validate().valid, true, 'corrected values pass');
        assert.equal(summary.textContent.trim(), '', 'stale problems are cleared');

        ctx.email.setValue('still-bad');
        assert.equal(ctx.validator.validate().valid, false);
        assert.match(summary.textContent, /Enter a valid email/);
        assert.equal(summary.textContent.includes('This field is required.'), false,
            'a previous submit\'s error is not replayed');
    } finally {
        teardown(ctx);
    }
});

test('two forms each keep their own summary region', () => {
    const first = buildForm();
    const second = buildForm();
    try {
        first.name.setValue('Ada');
        first.email.setValue('ada@example.com');
        assert.equal(first.validator.validate().valid, true);
        assert.equal(first.form.querySelector('.pcx-vform-summary').textContent.trim(), '');

        assert.equal(second.validator.validate().valid, false);
        const secondSummary = second.form.querySelector('.pcx-vform-summary');
        assert.ok(secondSummary, 'the second form has its own summary');
        assert.match(secondSummary.textContent, /This field is required\./,
            'the second form sees its own errors');
    } finally {
        teardown(first);
        teardown(second);
    }
});
