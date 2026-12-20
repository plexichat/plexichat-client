/**
 * In-app prompt dialog returning a Promise.
 *
 * Built on the accessible dialog service, so it inherits the focus trap,
 * Escape handling and focus restoration. A validation callback can reject a
 * value (synchronously or asynchronously); while it rejects, the dialog stays
 * open, the invalid input is flagged with aria-invalid and the reason is
 * announced in a live error region.
 */

import { createDialog } from './dialog.js';

/**
 * Ask the user for a single value.
 *
 * @param {object} [options]
 * @param {string} [options.title='Enter a value'] - Dialog title.
 * @param {string} [options.message=''] - Description shown under the title.
 * @param {string} [options.label=''] - Field label (falls back to the title; visually hidden when equal).
 * @param {string} [options.value=''] - Initial field value.
 * @param {string} [options.placeholder=''] - Field placeholder.
 * @param {string} [options.inputType='text'] - Input `type`.
 * @param {string} [options.confirmLabel='OK'] - Submit button text.
 * @param {string} [options.cancelLabel='Cancel'] - Cancel button text.
 * @param {Function|null} [options.validate=null] - Called with the value; return an error string / false to reject.
 * @param {string} [options.className=''] - Extra dialog class.
 * @returns {Promise<string|null>} The accepted value, or null when dismissed.
 *   The returned promise also has a `.dialog` handle for advanced control.
 */
export function showPrompt(options = {}) {
    const {
        title = 'Enter a value',
        message = '',
        label = '',
        value = '',
        placeholder = '',
        inputType = 'text',
        confirmLabel = 'OK',
        cancelLabel = 'Cancel',
        validate = null,
        className = '',
    } = options;

    const form = document.createElement('form');
    form.className = 'pcx-prompt-form';

    const fieldId = `pcx-prompt-input-${Math.random().toString(36).slice(2)}`;
    const errorId = `${fieldId}-error`;

    const labelEl = document.createElement('label');
    labelEl.className = 'pcx-prompt-label';
    labelEl.htmlFor = fieldId;
    const visibleLabel = label || title;
    labelEl.textContent = visibleLabel;
    if (!label) labelEl.classList.add('pcx-sr-only');

    const input = document.createElement('input');
    input.className = 'pcx-prompt-input';
    input.id = fieldId;
    input.type = inputType;
    input.value = value == null ? '' : String(value);
    if (placeholder) input.placeholder = String(placeholder);
    input.setAttribute('aria-describedby', errorId);

    const errorEl = document.createElement('div');
    errorEl.className = 'pcx-prompt-error';
    errorEl.id = errorId;
    errorEl.setAttribute('role', 'alert');
    // role=alert is implicitly assertive; an explicit polite aria-live would
    // override that and downgrade a validation failure to a status message.
    errorEl.setAttribute('aria-live', 'assertive');

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'btn btn-secondary pcx-prompt-cancel';
    cancelButton.textContent = cancelLabel;

    const submitButton = document.createElement('button');
    submitButton.type = 'submit';
    submitButton.className = 'btn btn-primary pcx-prompt-submit';
    submitButton.textContent = confirmLabel;

    form.append(labelEl, input, errorEl);
    let pending = false;

    const dialog = createDialog({
        title,
        description: message,
        content: form,
        className: `pcx-prompt ${className}`.trim(),
        initialFocus: input,
        onClose: () => {
            form.removeEventListener('submit', onSubmit);
            cancelButton.removeEventListener('click', onCancel);
            input.removeEventListener('input', onInput);
            input.removeEventListener('keydown', onInputKeydown);
        },
    });
    dialog.footer.append(cancelButton, submitButton);

    function clearError() {
        errorEl.textContent = '';
        input.removeAttribute('aria-invalid');
    }

    // A rejected value stays flagged until the user edits it. Clearing on
    // input (without re-validating) avoids a fresh error on every keystroke.
    function onInput() {
        if (input.getAttribute('aria-invalid') === 'true') clearError();
    }

    async function onSubmit(event) {
        if (event) event.preventDefault();
        if (pending || !dialog.isOpen) return;
        pending = true;
        submitButton.disabled = true;
        clearError();

        let errorMessage = null;
        if (typeof validate === 'function') {
            try {
                const result = await validate(input.value);
                if (typeof result === 'string' && result) errorMessage = result;
                else if (result === false) errorMessage = 'Invalid value';
            } catch (error) {
                errorMessage = (error && error.message) || 'Invalid value';
            }
        }

        pending = false;
        submitButton.disabled = false;
        if (!dialog.isOpen) return;

        if (errorMessage) {
            errorEl.textContent = errorMessage;
            input.setAttribute('aria-invalid', 'true');
            input.focus();
            return;
        }
        dialog.close(input.value);
    }

    function onCancel() {
        dialog.close(null);
    }

    function onInputKeydown(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    }

    form.addEventListener('submit', onSubmit);
    cancelButton.addEventListener('click', onCancel);
    input.addEventListener('input', onInput);
    input.addEventListener('keydown', onInputKeydown);
    dialog.open();

    // Escape / backdrop / close button resolve `undefined`; normalise to null.
    const result = dialog.closed.then((answer) => (answer === undefined ? null : answer));
    result.dialog = dialog;
    return result;
}
