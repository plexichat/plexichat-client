/**
 * Replace-all confirmation dialog for PlexiScribe's find/replace bar.
 *
 * Uses the shared accessible dialog primitive so the confirmation is labelled,
 * focus-trapped, Escape-dismissible and dismissible only by an explicit choice.
 */
import { createDialog } from '../ui/dialog.js';

/**
 * Ask the user to confirm a destructive replace-all operation.
 * @param {number} count number of matches that will be replaced
 * @param {string} replacement the replacement text
 * @returns {Promise<boolean>} true only when the user confirms
 */
export function confirmReplaceAll(count, replacement) {
    const total = Math.max(0, Number(count) || 0);
    return new Promise((resolve) => {
        let settled = false;
        let dialog;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(!!value);
            if (dialog && dialog.isOpen) dialog.close();
        };
        dialog = createDialog({
            title: 'Replace all matches?',
            description: `This will replace ${total} match${total === 1 ? '' : 'es'} with "${String(replacement == null ? '' : replacement)}". This action cannot be undone from the find bar.`,
            className: 'plexiscribe-replace-confirm',
            closeOnBackdrop: false,
            onClose: () => finish(false),
        });

        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'ribbon-btn plexiscribe-replace-cancel';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => finish(false));

        const confirm = document.createElement('button');
        confirm.type = 'button';
        confirm.className = 'ribbon-btn plexiscribe-replace-confirm-btn';
        confirm.textContent = 'Replace ' + total;
        confirm.addEventListener('click', () => finish(true));

        dialog.footer.append(cancel, confirm);
        dialog.open();
        if (typeof confirm.focus === 'function') confirm.focus();
    });
}
