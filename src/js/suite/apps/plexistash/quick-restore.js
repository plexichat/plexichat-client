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
    button.textContent = label;
    button.setAttribute('aria-label', `Restore version ${version.id ?? ''} immediately`);
    button.disabled = Boolean(disabled);

    button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        button.textContent = 'Restoring…';
        button.setAttribute('aria-busy', 'true');
        try {
            await onRestore?.(version);
            button.textContent = 'Restored';
        } catch {
            button.textContent = 'Retry restore';
            button.disabled = false;
        } finally {
            button.removeAttribute('aria-busy');
        }
    });
    return button;
}
