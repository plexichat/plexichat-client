/**
 * PlexiSum live-workspace conflict banner.
 *
 * The live (Univer) workspace surfaces a write conflict — a 409 that survived
 * the single revision retry on cell ops, CSV/XLSX import, or workbook upload —
 * as a persistent banner offering to reload the authoritative server copy.
 * This mirrors the local viewer's merge-conflict banner. The DOM lives here so
 * it can be unit-tested without pulling in the whole workspace.
 *
 * @param {{message: string, onReload?: Function, onDismiss?: Function}} [options]
 * @returns {HTMLElement} a ``.plexisum-conflict-banner`` element (hidden until
 *   the workspace adds ``is-open``).
 */
export function renderConflictBanner({ message, onReload, onDismiss } = {}) {
    const banner = document.createElement('div');
    banner.className = 'plexisum-conflict-banner';
    banner.setAttribute('role', 'alert');
    banner.setAttribute('aria-live', 'assertive');

    const copy = document.createElement('span');
    copy.className = 'plexisum-conflict-copy';
    copy.textContent = message;
    banner.appendChild(copy);

    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'btn btn-secondary btn-sm';
    reload.textContent = 'Reload from server';
    reload.setAttribute('aria-label', 'Reload the workbook from the server');
    reload.addEventListener('click', () => onReload?.());
    banner.appendChild(reload);

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'icon-btn plexisum-conflict-dismiss';
    dismiss.textContent = '×';
    dismiss.setAttribute('aria-label', 'Dismiss conflict notice');
    dismiss.addEventListener('click', () => onDismiss?.());
    banner.appendChild(dismiss);

    return banner;
}
