import { syncQuickRestoreButton } from './quick-restore-aria.js';

/**
 * One-click version restore.
 *
 * The standard restore path asks for confirmation; this control offers a
 * single-activation alternative for the common case. Restores are
 * server-authoritative and non-destructive (a new version is created), so no
 * client-side byte mutation happens here. Busy and failure states are exposed
 * on the button itself for assistive technology.
 */

/**
 * Build a one-click restore button for a version row.
 *
 * @param {{version?: Object, onRestore?: (version: Object) => void|Promise,
 *   disabled?: boolean, label?: string}} [options]
 * @returns {HTMLButtonElement}
 */
export function createQuickRestoreButton({
    version = {},
    onRestore,
    disabled = false,
    label = 'Quick restore',
} = {}) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-secondary btn-sm plexistash-version-quick-restore';
    syncQuickRestoreButton(button, version, 'idle', label);
    button.disabled = Boolean(disabled);

    button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        syncQuickRestoreButton(button, version, 'busy', label);
        button.setAttribute('aria-busy', 'true');
        try {
            await onRestore?.(version);
            syncQuickRestoreButton(button, version, 'success', label);
        } catch {
            syncQuickRestoreButton(button, version, 'error', label);
            button.disabled = false;
        } finally {
            button.removeAttribute('aria-busy');
        }
    });
    return button;
}
