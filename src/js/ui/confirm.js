/**
 * In-app confirm dialog returning a Promise.
 *
 * Reuses the accessible dialog service. Resolves `true` when the user accepts
 * and `false` when they cancel, press Escape or click the backdrop. The
 * destructive variant styles the action button as dangerous and, importantly,
 * focuses the safe Cancel button by default so an accidental Enter cannot
 * trigger an irreversible action.
 */

import { createDialog } from './dialog.js';

/**
 * Ask the user to confirm an action.
 *
 * @param {object} [options]
 * @param {string} [options.title='Are you sure?'] - Dialog title.
 * @param {string} [options.message=''] - Explanation of the action being confirmed.
 * @param {string} [options.confirmLabel='Confirm'] - Accept button text.
 * @param {string} [options.cancelLabel='Cancel'] - Cancel button text.
 * @param {boolean} [options.destructive=false] - Style as a dangerous action and focus Cancel.
 * @param {boolean} [options.focusConfirm=false] - Focus the confirm button instead (ignored for destructive dialogs, which always focus Cancel).
 * @param {string} [options.className=''] - Extra dialog class.
 * @returns {Promise<boolean>} True when confirmed, false when dismissed.
 *   The returned promise also has a `.dialog` handle for advanced control.
 */
export function showConfirm(options = {}) {
    const {
        title = 'Are you sure?',
        message = '',
        confirmLabel = 'Confirm',
        cancelLabel = 'Cancel',
        destructive = false,
        focusConfirm = false,
        className = '',
    } = options;

    const dialogClasses = ['pcx-confirm', className];
    if (destructive) dialogClasses.push('pcx-dialog--destructive');

    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.className = 'btn btn-secondary pcx-confirm-cancel';
    cancelButton.textContent = cancelLabel;

    const confirmButton = document.createElement('button');
    confirmButton.type = 'button';
    confirmButton.className = `btn pcx-confirm-accept ${destructive ? 'btn-danger' : 'btn-primary'}`;
    confirmButton.textContent = confirmLabel;
    if (destructive) confirmButton.setAttribute('data-destructive', 'true');

    const dialog = createDialog({
        title,
        description: message,
        className: dialogClasses.filter(Boolean).join(' '),
        // Destructive dialogs must never default-focus the irreversible
        // action, even if a caller passes focusConfirm (deleteChannel /
        // deleteRole pass it): an accidental Enter would delete. Gate the
        // opt-in on !destructive so Cancel always holds initial focus there.
        initialFocus: focusConfirm && !destructive ? confirmButton : (destructive ? cancelButton : confirmButton),
        onClose: () => {
            cancelButton.removeEventListener('click', onCancel);
            confirmButton.removeEventListener('click', onConfirm);
        },
    });

    const description = dialog.body.querySelector('.pcx-dialog-description');
    if (description) description.classList.add('pcx-confirm-message');
    dialog.footer.append(cancelButton, confirmButton);

    function onCancel() {
        dialog.close(false);
    }

    function onConfirm() {
        dialog.close(true);
    }

    cancelButton.addEventListener('click', onCancel);
    confirmButton.addEventListener('click', onConfirm);
    dialog.open();

    // Escape / backdrop / close button resolve `undefined`: treat as cancel.
    const result = dialog.closed.then((answer) => answer === true);
    result.dialog = dialog;
    return result;
}
