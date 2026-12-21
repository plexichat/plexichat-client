/**
 * Minimal field-level validation feedback for the shell forms (channel create,
 * join server, server settings).
 *
 * These forms used to report a failed submit only in a form-level error node:
 * the offending control was not flagged, had no link to the visible message,
 * kept focus on the submit button, and stayed invalid after the user fixed it.
 * This mirrors the 2FA fix (commit b0e0a8d0): flag the control with
 * aria-invalid, associate the message via aria-describedby, announce it and
 * move focus there, then clear the state on correction. Toast/form copy is
 * left untouched.
 */

const FIELD_ERROR_HANDLER = Symbol('pcxFormFieldErrorHandler');

function describedByWithout(field, errorId) {
    return (field.getAttribute('aria-describedby') || '')
        .split(/\s+/)
        .filter((token) => token && token !== errorId);
}

/**
 * Clear one field's invalid state, its aria-describedby link, its inline copy
 * and the correction listener when the caller already holds the element.
 * Used by the shared modal opener, which sweeps retained dialogs without
 * assuming every flagged control has an id. Safe to call when the field was
 * never flagged.
 * @param {Element} field
 * @param {string} errorId
 */
export function clearFieldErrorOn(field, errorId) {
    if (!field) return;
    const doc = field.ownerDocument
        || (typeof document !== 'undefined' ? document : null);
    const error = doc?.getElementById?.(errorId);
    const handler = field[FIELD_ERROR_HANDLER];
    if (handler) {
        field.removeEventListener('input', handler);
        field.removeEventListener('change', handler);
        delete field[FIELD_ERROR_HANDLER];
    }
    field.removeAttribute('aria-invalid');
    const kept = describedByWithout(field, errorId);
    if (kept.length) field.setAttribute('aria-describedby', kept.join(' '));
    else field.removeAttribute('aria-describedby');
    if (error) error.textContent = '';
}

/**
 * Clear one field's invalid state by id. Safe to call when the field was
 * never flagged.
 * @param {string} fieldId
 * @param {string} errorId
 */
export function clearFieldError(fieldId, errorId) {
    clearFieldErrorOn(document.getElementById?.(fieldId), errorId);
}

/**
 * Flag the offending control, link + announce the visible error and focus the
 * field. The first correction clears everything immediately.
 * @param {string} fieldId
 * @param {string} errorId
 * @param {string} message
 * @returns {boolean} true when both the field and the error node were found.
 */
export function flagFieldError(fieldId, errorId, message) {
    const field = document.getElementById?.(fieldId);
    const error = document.getElementById?.(errorId);
    if (!field || !error) return false;
    clearFieldError(fieldId, errorId);
    error.textContent = message;
    error.setAttribute('role', 'alert');
    error.setAttribute('aria-live', 'assertive');
    field.setAttribute('aria-invalid', 'true');
    const describedBy = describedByWithout(field, errorId);
    describedBy.push(errorId);
    field.setAttribute('aria-describedby', describedBy.join(' '));
    field.focus();
    const onCorrection = () => clearFieldError(fieldId, errorId);
    field[FIELD_ERROR_HANDLER] = onCorrection;
    field.addEventListener('input', onCorrection);
    field.addEventListener('change', onCorrection);
    return true;
}
