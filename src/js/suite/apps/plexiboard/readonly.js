/**
 * PlexiBoard read-only enforcement.
 *
 * Editing a board requires the `artifact.edit` scope (or the server's explicit
 * `can_edit` grant, or ownership). The check fails closed: absent permission
 * information never implies edit access. When access is denied, every board
 * control is disabled and a clear banner explains why.
 */

import { el, icon } from './dom.js';

export const EDIT_SCOPE = 'artifact.edit';

const READONLY_REASON = `You have view access to this board. Editing requires the ${EDIT_SCOPE} permission.`;

/** Read the first non-null value that lives on the object itself (never inherited). */
function firstOwn(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] != null) return obj[key];
    }
    return undefined;
}

/**
 * Decide whether the current user may edit a board. Fail closed.
 *
 * @param {Object} artifact Board artifact with permission metadata.
 * @param {Object} [options]
 * @param {Object|string|number} [options.currentUser]
 * @param {string|number} [options.currentUserId]
 * @param {boolean} [options.forceReadOnly]
 * @returns {boolean}
 */
export function canEditBoard(artifact, options = {}) {
    if (options.forceReadOnly === true) return false;
    // Permission and identity fields are read from OWN properties only: a
    // polluted Object.prototype must not invent `can_edit`, scopes or ownership.
    const permissions = firstOwn(artifact, ['my_permissions', 'permissions']);

    if (permissions && typeof permissions === 'object' && !Array.isArray(permissions)
        && firstOwn(permissions, ['can_edit']) !== undefined) {
        if (permissions.can_edit === false) return false;
        if (permissions.can_edit === true) return true;
    }

    const scopes = Array.isArray(permissions) ? permissions
        : (Array.isArray(firstOwn(artifact, ['scopes'])) ? firstOwn(artifact, ['scopes']) : []);
    // A wildcard is deliberately NOT accepted: read-only enforcement fails
    // closed when the exact edit scope is missing.
    if (scopes.includes(EDIT_SCOPE)) return true;

    const ownerId = firstOwn(artifact, ['owner_id', 'ownerId', 'author_id', 'authorId']);
    const userId = firstOwn(options, ['currentUserId'])
        ?? firstOwn(options.currentUser, ['id', 'user_id', 'userId']);
    if (ownerId !== undefined && userId !== undefined && String(ownerId) === String(userId)) {
        return true;
    }
    return false;
}

/** Render the read-only banner shown to viewers. */
export function renderReadOnlyBanner(reason = READONLY_REASON) {
    const banner = el('div', 'plexiboard-readonly-banner');
    banner.setAttribute('role', 'note');
    banner.append(icon('lock-simple', 'plexiboard-readonly-icon'));
    const copy = el('div', 'plexiboard-readonly-copy');
    copy.append(el('strong', '', 'Read-only board'));
    copy.append(el('span', '', String(reason)));
    banner.appendChild(copy);
    return banner;
}

/**
 * Enforce read-only mode across a rendered board surface.
 *
 * Disables tool, undo and redo controls, marks the surface with
 * `data-readonly`, and inserts/removes the banner. Controls that were already
 * disabled for unrelated reasons are restored when editing is allowed again.
 *
 * @param {HTMLElement} root
 * @param {{editable?: boolean, reason?: string}} [options]
 * @returns {boolean} the effective editable state
 */
export function enforceReadOnly(root, { editable = false, reason = READONLY_REASON } = {}) {
    if (!root) return editable;
    const readOnly = !editable;
    root.dataset.readonly = String(readOnly);

    const controls = root.querySelectorAll('[data-board-tool], .plexiboard-tool, .plexiboard-undo, .plexiboard-redo');
    for (const control of controls) {
        if (readOnly) {
            if (control.dataset.preReadonlyDisabled === undefined) {
                control.dataset.preReadonlyDisabled = String(Boolean(control.disabled));
            }
            control.disabled = true;
            control.setAttribute('aria-disabled', 'true');
        } else if (control.dataset.preReadonlyDisabled !== undefined) {
            control.disabled = control.dataset.preReadonlyDisabled === 'true';
            delete control.dataset.preReadonlyDisabled;
            control.removeAttribute('aria-disabled');
        }
    }

    root.querySelector('.plexiboard-readonly-banner')?.remove();
    if (readOnly) {
        const banner = renderReadOnlyBanner(reason);
        const anchor = root.querySelector('.plexiboard-workspace-controls') || root.firstChild;
        if (anchor && anchor !== banner) root.insertBefore(banner, anchor);
        else root.prepend(banner);
    }
    return !readOnly;
}

export { READONLY_REASON as readOnlyReason };
