/**
 * Reusable validated form controls.
 *
 * Each field is a self-contained DOM component with a label, optional hint,
 * an inline error region and correct ARIA wiring
 * (`aria-describedby` -> hint + error, `aria-invalid` toggled on failure,
 * `aria-required` for required fields). Validation is synchronous and pure at
 * the core (`runValidators`), which keeps it easy to test and reuse.
 */

let nextId = 0;
function makeId(prefix) {
    nextId += 1;
    return `${prefix}-${nextId}`;
}

/**
 * Run validators in order and return the first error message, or null.
 * A validator returning a non-empty string or `false` rejects the value.
 */
export function runValidators(value, validators = [], context = {}) {
    for (const validator of validators || []) {
        if (typeof validator !== 'function') continue;
        const result = validator(value, context);
        if (typeof result === 'string' && result) return result;
        if (result === false) return 'Invalid value';
    }
    return null;
}

export function required(message = 'This field is required.') {
    return (value) => {
        const empty = value == null || String(value).trim() === '';
        return empty ? message : null;
    };
}

export function minLength(length, message) {
    return (value) => (
        String(value ?? '').length >= length ? null : (message || `Must be at least ${length} characters.`)
    );
}

export function matches(pattern, message) {
    return (value) => (pattern.test(String(value ?? '')) ? null : (message || 'Invalid format.'));
}

function normaliseValidateOn(value) {
    const setting = String(value || 'blur').toLowerCase();
    if (setting === 'input' || setting === 'change') return 'input';
    if (setting === 'both' || setting === 'always') return 'both';
    return 'blur';
}

function makeSelectOptions(control, options = [], placeholder) {
    if (placeholder) {
        const empty = document.createElement('option');
        empty.value = '';
        empty.textContent = placeholder;
        empty.disabled = true;
        empty.selected = true;
        control.appendChild(empty);
    }
    for (const raw of options) {
        const option = document.createElement('option');
        if (raw && typeof raw === 'object') {
            option.value = raw.value == null ? '' : String(raw.value);
            option.textContent = raw.label == null ? String(raw.value) : String(raw.label);
            if (raw.disabled) option.disabled = true;
        } else {
            option.value = raw == null ? '' : String(raw);
            option.textContent = raw == null ? '' : String(raw);
        }
        control.appendChild(option);
    }
}

/**
 * Build a validated field.
 * @param {object} options
 * @param {'input'|'select'|'textarea'} [options.tag='input']
 * @param {string} [options.type='text'] - Input type.
 * @param {string} [options.label] - Visible label (falls back to name/id).
 * @param {string} [options.name] - Form name, used as the error key.
 * @param {string} [options.id] - Explicit control id (generated when omitted).
 * @param {*} [options.value] - Initial value.
 * @param {string} [options.placeholder] - Placeholder (input/textarea) or empty option label (select).
 * @param {string} [options.hint] - Persisted helper text, linked via aria-describedby.
 * @param {boolean} [options.required=false]
 * @param {Function[]} [options.validators=[]]
 * @param {'blur'|'input'|'both'} [options.validateOn='blur']
 * @param {Array} [options.options=[]] - Select options.
 * @param {string[]} [options.describedBy=[]] - Extra ids to append to aria-describedby.
 * @returns {object} Field handle.
 */
export function createValidatedField(options = {}) {
    const {
        tag = 'input',
        type = 'text',
        label,
        name = '',
        value,
        placeholder = '',
        hint = '',
        required: isRequired = false,
        validators = [],
        validateOn = 'blur',
        options: optionList = [],
        describedBy = [],
        className = '',
    } = options;

    const policy = normaliseValidateOn(validateOn);
    const id = options.id || makeId(`pcx-vfield-${tag}`);
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;

    const root = document.createElement('div');
    root.className = `pcx-vfield ${className}`.trim();
    root.dataset.field = name || id;

    const labelEl = document.createElement('label');
    labelEl.className = 'pcx-vfield-label';
    labelEl.htmlFor = id;
    labelEl.textContent = label || name || id;

    let control;
    if (tag === 'select') {
        control = document.createElement('select');
        makeSelectOptions(control, optionList, placeholder);
    } else if (tag === 'textarea') {
        control = document.createElement('textarea');
        if (placeholder) control.placeholder = placeholder;
    } else {
        control = document.createElement('input');
        control.type = type;
        if (placeholder) control.placeholder = placeholder;
    }
    control.id = id;
    control.className = 'pcx-vfield-control';
    if (name) control.name = name;
    if (isRequired) {
        control.required = true;
        control.setAttribute('aria-required', 'true');
        root.classList.add('pcx-vfield-required');
    }
    if (value !== undefined && value !== null) control.value = String(value);

    const describedIds = [];
    if (hint) describedIds.push(hintId);
    describedIds.push(errorId);
    for (const extra of describedBy) if (extra) describedIds.push(extra);
    control.setAttribute('aria-describedby', Array.from(new Set(describedIds)).join(' '));

    let hintEl = null;
    if (hint) {
        hintEl = document.createElement('span');
        hintEl.id = hintId;
        hintEl.className = 'pcx-vfield-hint';
        hintEl.textContent = hint;
    }

    const errorEl = document.createElement('span');
    errorEl.id = errorId;
    errorEl.className = 'pcx-vfield-error';
    errorEl.setAttribute('role', 'alert');
    // role=alert is implicitly assertive; an explicit polite aria-live used to
    // override that and downgrade genuine validation failures to a status
    // message a screen-reader user could miss. Keep errors assertive (matching
    // the toast policy) while leaving caller-supplied, localizable copy alone.
    errorEl.setAttribute('aria-live', 'assertive');

    root.append(labelEl, control);
    if (hintEl) root.appendChild(hintEl);
    root.appendChild(errorEl);

    let touched = false;
    let errorMessage = null;

    function getValue() {
        return control.value;
    }

    function setError(message) {
        errorMessage = message || null;
        errorEl.textContent = errorMessage || '';
        if (errorMessage) control.setAttribute('aria-invalid', 'true');
        else control.removeAttribute('aria-invalid');
        root.classList.toggle('is-invalid', Boolean(errorMessage));
        return !errorMessage;
    }

    function validate() {
        let error = null;
        if (isRequired && String(getValue()).trim() === '') {
            error = 'This field is required.';
        }
        if (!error) error = runValidators(getValue(), validators, { control, name });
        return setError(error);
    }

    function onBlur() {
        touched = true;
        if (policy === 'blur' || policy === 'both') validate();
    }

    function onChange() {
        if (policy === 'input' || policy === 'both' || touched) validate();
    }

    control.addEventListener('blur', onBlur);
    control.addEventListener('input', onChange);
    control.addEventListener('change', onChange);

    return {
        element: root,
        control,
        errorElement: errorEl,
        id,
        name,
        get error() { return errorMessage; },
        getValue,
        setValue(next) {
            control.value = next == null ? '' : String(next);
            return this;
        },
        validate,
        setError,
        clearError() { return setError(null); },
        focus() { control.focus(); return this; },
        reset() {
            touched = false;
            control.value = value == null ? '' : String(value);
            setError(null);
            return this;
        },
        isValid() { return !errorMessage; },
        destroy() {
            control.removeEventListener('blur', onBlur);
            control.removeEventListener('input', onChange);
            control.removeEventListener('change', onChange);
            if (root.parentNode) root.parentNode.removeChild(root);
        },
    };
}

export const createValidatedInput = (options = {}) => createValidatedField({ ...options, tag: 'input' });
export const createValidatedSelect = (options = {}) => createValidatedField({ ...options, tag: 'select' });
export const createValidatedTextarea = (options = {}) => createValidatedField({ ...options, tag: 'textarea' });

/**
 * Store a result under a caller-supplied key as an own data property.
 *
 * Field names can be server- or URL-derived, so `result[key] = value` is a
 * prototype-pollution sink: with key `__proto__` it invokes the inherited
 * setter (mutating the result's prototype, or silently dropping string
 * values). `defineProperty` writes a plain own key and leaves the prototype
 * untouched, while keeping the result an ordinary object for consumers.
 */
function setResultValue(result, key, value) {
    Object.defineProperty(result, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
    });
    return result;
}

/**
 * Build one persistent summary region for a form. It is created per validator
 * (never at module scope) and placed before the first field when the form is
 * already in the document, so the region is stable for assistive tech to
 * observe and cannot carry another form's errors across submissions.
 */
function createFormSummary(fields = []) {
    const summary = document.createElement('div');
    summary.className = 'pcx-vform-summary';
    summary.setAttribute('role', 'alert');
    summary.setAttribute('aria-live', 'assertive');
    const anchor = fields.find((field) => field && field.element && field.element.parentNode);
    if (anchor) anchor.element.parentNode.insertBefore(summary, anchor.element);
    return summary;
}

/**
 * Rebuild the summary from this validation pass only. The region is reused;
 * its contents are replaced even on a clean submit, so a previous failure is
 * never replayed as a stale announcement.
 */
export function renderFormSummary(summary, fields = [], errors = {}) {
    if (!summary) return;
    summary.textContent = '';
    const keys = Object.keys(errors);
    if (!keys.length) return;

    const label = document.createElement('div');
    label.textContent = keys.length === 1
        ? 'Please correct the following problem:'
        : `Please correct the following ${keys.length} problems:`;
    summary.appendChild(label);

    const list = document.createElement('ul');
    for (const field of fields) {
        if (!field) continue;
        const key = field.name || field.id;
        if (!Object.prototype.hasOwnProperty.call(errors, key)) continue;
        const item = document.createElement('li');
        const fieldLabel = field.element?.querySelector?.('label')?.textContent?.trim();
        // Each error must be a link so keyboard and screen-reader users can
        // jump from the summary straight to the offending control, whose id
        // is stable for the lifetime of the form.
        const link = document.createElement('a');
        link.setAttribute('href', `#${field.id}`);
        link.textContent = `${fieldLabel || key}: ${errors[key]}`;
        item.appendChild(link);
        list.appendChild(item);
    }
    summary.appendChild(list);
}

/**
 * Coordinate a group of validated fields as one form.
 * @param {object[]} fields - Handles from createValidatedField.
 * @param {object} [options]
 * @param {boolean} [options.focusFirst=true] - Focus the first invalid control.
 * @returns {object} Validator with validate()/reset().
 */
export function createFormValidator(fields = [], options = {}) {
    const focusFirst = options.focusFirst !== false;
    const summaryElement = createFormSummary(fields);
    return {
        summaryElement,
        validate() {
            const errors = {};
            const values = {};
            let valid = true;
            let firstInvalid = null;
            for (const field of fields) {
                const key = field.name || field.id;
                setResultValue(values, key, field.getValue());
                if (!field.validate()) {
                    valid = false;
                    setResultValue(errors, key, field.error);
                    if (!firstInvalid) firstInvalid = field;
                }
            }
            renderFormSummary(summaryElement, fields, errors);
            if (!valid && focusFirst && firstInvalid) firstInvalid.focus();
            return { valid, errors, values };
        },
        reset() {
            fields.forEach((field) => field.reset());
            renderFormSummary(summaryElement, fields, {});
        },
    };
}
