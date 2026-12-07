import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;

const {
    runValidators,
    required,
    minLength,
    matches,
    createValidatedInput,
    createValidatedSelect,
    createValidatedTextarea,
    createFormValidator,
} = await import('../../src/js/ui/validated-fields.js');

function fire(control, type) {
    control.dispatchEvent(new window.Event(type, { bubbles: true }));
}

test('runValidators returns the first string error, treats false as invalid and otherwise passes', () => {
    assert.equal(runValidators('ok', []), null);
    assert.equal(runValidators('', [required()]), 'This field is required.');
    assert.equal(runValidators('ab', [minLength(3)]), 'Must be at least 3 characters.');
    assert.equal(runValidators('abc', [minLength(3)]), null);
    assert.equal(runValidators('x', [() => false]), 'Invalid value');
    assert.equal(runValidators('123', [matches(/^\d+$/)]), null);
    assert.equal(runValidators('abc', [matches(/^\d+$/, 'Digits only')]), 'Digits only');
    assert.equal(runValidators('x', [null, undefined, () => true]), null);
});

test('validated input wires label, hint and error ids through aria-describedby', () => {
    const field = createValidatedInput({
        name: 'email',
        label: 'Email',
        hint: 'We never share it.',
        required: true,
        validators: [matches(/^[^@]+@[^@]+$/, 'Enter a valid email')],
    });
    const control = field.control;
    assert.equal(field.element.querySelector('label').htmlFor, control.id);
    assert.equal(control.getAttribute('aria-required'), 'true');

    const described = control.getAttribute('aria-describedby').split(' ');
    assert.deepEqual(described, [`${field.id}-hint`, `${field.id}-error`]);
    assert.equal(field.element.querySelector('.pcx-vfield-hint').id, `${field.id}-hint`);
    assert.equal(field.errorElement.id, `${field.id}-error`);
    assert.equal(field.errorElement.getAttribute('role'), 'alert');

    assert.equal(field.validate(), false);
    assert.equal(control.getAttribute('aria-invalid'), 'true');
    assert.equal(field.errorElement.textContent, 'This field is required.');
    assert.equal(field.element.classList.contains('is-invalid'), true);

    control.value = 'nope';
    assert.equal(field.validate(), false);
    assert.equal(field.error, 'Enter a valid email');

    control.value = 'a@b.com';
    assert.equal(field.validate(), true);
    assert.equal(control.hasAttribute('aria-invalid'), false);
    assert.equal(field.errorElement.textContent, '');
    field.destroy();
});

test('validateOn input validates live while blur mode waits for first blur', () => {
    const live = createValidatedInput({ name: 'code', validateOn: 'input', validators: [minLength(3)] });
    live.control.value = 'x';
    fire(live.control, 'input');
    assert.equal(live.isValid(), false, 'input policy validates immediately');

    const onBlur = createValidatedInput({ name: 'code2', validators: [minLength(3)] });
    onBlur.control.value = 'x';
    fire(onBlur.control, 'input');
    assert.equal(onBlur.isValid(), true, 'blur policy does not validate on typing');
    fire(onBlur.control, 'blur');
    assert.equal(onBlur.isValid(), false);
    // Once touched, later input re-validates so the error clears live.
    onBlur.control.value = 'long enough';
    fire(onBlur.control, 'input');
    assert.equal(onBlur.isValid(), true);
    live.destroy();
    onBlur.destroy();
});

test('validated select and textarea render correctly and validate', () => {
    const select = createValidatedSelect({
        name: 'color',
        label: 'Colour',
        required: true,
        placeholder: 'Choose…',
        options: [
            { value: 'r', label: 'Red' },
            { value: 'b', label: 'Blue', disabled: true },
        ],
        validateOn: 'both',
    });
    assert.equal(select.control.tagName, 'SELECT');
    assert.equal(select.control.options.length, 3);
    assert.equal(select.control.options[2].textContent, 'Blue');
    assert.equal(select.control.options[2].disabled, true);
    assert.equal(select.validate(), false);
    select.setValue('r');
    fire(select.control, 'change');
    assert.equal(select.getValue(), 'r');
    assert.equal(select.isValid(), true);

    const area = createValidatedTextarea({ name: 'bio', label: 'Bio', validators: [minLength(5)] });
    assert.equal(area.control.tagName, 'TEXTAREA');
    assert.equal(area.validate(), false);
    select.destroy();
    area.destroy();
});

test('createFormValidator validates all fields, reports errors and focuses the first invalid', () => {
    const a = createValidatedInput({ name: 'first', required: true });
    const b = createValidatedInput({ name: 'last', required: true });
    document.body.append(a.element, b.element);
    const form = createFormValidator([a, b]);
    const result = form.validate();
    assert.equal(result.valid, false);
    assert.deepEqual(Object.keys(result.errors), ['first', 'last']);
    assert.ok(document.activeElement === a.control, 'first invalid control receives focus');

    a.setValue('A');
    b.setValue('B');
    const ok = form.validate();
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.values, { first: 'A', last: 'B' });

    form.reset();
    assert.equal(a.getValue(), '');
    assert.equal(a.isValid(), true);
    a.destroy();
    b.destroy();
});

test('createFormValidator field names cannot pollute the result prototypes', () => {
    // Field names are commonly derived from server/URL input. With a plain
    // `result[key] = value`, key `__proto__` hits the inherited setter and
    // mutates the accumulator's prototype (or silently drops string values).
    const attackerValue = { injected: 'yes' };
    const poisoned = {
        name: '__proto__',
        id: '__proto__',
        getValue: () => attackerValue,
        validate: () => false,
        error: 'Rejected',
        focus() {},
    };
    const result = createFormValidator([poisoned], { focusFirst: false }).validate();

    assert.equal(Object.getPrototypeOf(result.values), Object.prototype);
    assert.equal(Object.getPrototypeOf(result.errors), Object.prototype);
    assert.equal(Object.prototype.injected, undefined, 'global Object.prototype is untouched');

    // The value is still reported, but only as a plain own data property.
    assert.equal(Object.prototype.hasOwnProperty.call(result.values, '__proto__'), true);
    assert.equal(result.values.__proto__, attackerValue);
    assert.equal(result.values.injected, undefined, 'no inherited attacker data');
    assert.equal(Object.prototype.hasOwnProperty.call(result.errors, '__proto__'), true);
    assert.equal(result.errors.__proto__, 'Rejected');
});
