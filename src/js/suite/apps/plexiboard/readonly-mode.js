/**
 * PlexiBoard read-only mode.
 *
 * Editing is denied by default and only granted by an explicit `artifact.edit`
 * permission (or an explicit capability override). When access is read-only a
 * clear banner explains why, and every editing affordance inside the mounted
 * surface is disabled. Non-editing controls (back, share, zoom) are untouched.
 *
 * `setWorkspaceReadOnly` is reversible: it remembers each control's original
 * disabled state so a permission refresh can restore editing without a rerender.
 */

import { el, icon } from './dom.js';

export const BOARD_EDIT_PERMISSION = 'artifact.edit';

const EDIT_ALIASES = new Set(['artifact.edit', 'artifacts.edit', 'whiteboard.edit', 'edit']);
const EDITOR_ROLES = new Set(['owner', 'editor', 'admin', 'write']);
const DEFAULT_REASON = 'You have view-only access to this board.';

/** Editing affordances that read-only mode disables, by selector. */
export const EDIT_AFFORDANCE_SELECTOR = [
    '.plexiboard-tool',
    '.plexiboard-undo',
    '.plexiboard-redo',
    '.plexiboard-template',
    '.plexiboard-card-pin',
    '.plexiboard-create-btn',
    '.plexiboard-history-jump',
    '.plexiboard-grid-toggle',
    '[data-editing-affordance]',
].join(', ');

/** Canonicalize a permission string; unknown values never grant edit access. */
export function normalizeBoardPermission(value) {
    const text = String(value || '').trim().toLowerCase();
    return EDIT_ALIASES.has(text) ? BOARD_EDIT_PERMISSION : (text || null);
}

function hasEditPermission(permissions) {
    if (!Array.isArray(permissions)) return false;
    return permissions.some((permission) => {
        const normalized = normalizeBoardPermission(permission);
        return normalized === BOARD_EDIT_PERMISSION
            || normalized === 'artifact.*'
            || normalized === '*';
    });
}

/**
 * Decide whether the current user may edit a board. Fails closed: without an
 * explicit grant the board is read-only.
 *
 * @param {{permissions?: string[], permissionFlags?: Record<string, boolean>,
 *   role?: string, explicit?: boolean, canEdit?: boolean}} [context]
 * @returns {boolean}
 */
export function canEditBoard(context = {}) {
    if (context.explicit === false || context.canEdit === false) return false;
    if (context.canEdit === true || context.explicit === true) return true;
    const flag = context.permissionFlags?.[BOARD_EDIT_PERMISSION];
    if (flag === true) return true;
    if (flag === false) return false;
    if (hasEditPermission(context.permissions)) return true;
    if (context.role && EDITOR_ROLES.has(String(context.role).trim().toLowerCase())) return true;
    return false;
}

/** Build the access model consumed by the banner and surface decorator. */
export function boardAccessModel(context = {}) {
    const canEdit = canEditBoard(context);
    const reason = context.reason || (canEdit ? null : DEFAULT_REASON);
    return {
        canEdit,
        mode: canEdit ? 'edit' : 'readonly',
        reason,
        bannerText: canEdit ? null : (reason || DEFAULT_REASON),
    };
}

/** Render the prominent read-only banner shown at the top of the board. */
export function renderReadOnlyBanner({ reason = DEFAULT_REASON, boardTitle = '' } = {}) {
    const banner = el('div', 'plexiboard-readonly-banner');
    banner.setAttribute('role', 'note');
    banner.setAttribute('aria-live', 'polite');
    banner.dataset.readonlyBanner = '';
    banner.append(icon('lock-simple', 'plexiboard-readonly-icon'));
    const copy = el('div', 'plexiboard-readonly-copy');
    copy.appendChild(el('strong', '', 'View-only board'));
    const detail = boardTitle
        ? `${reason} Changes to “${boardTitle}” are disabled.`
        : reason;
    copy.appendChild(el('span', '', detail));
    banner.appendChild(copy);
    return banner;
}

const originals = new WeakMap();

function remember(node) {
    if (!originals.has(node)) {
        originals.set(node, { disabled: node.disabled, ariaDisabled: node.getAttribute('aria-disabled') });
    }
}

function restore(node) {
    const state = originals.get(node);
    if (!state) return;
    node.disabled = state.disabled;
    if (state.ariaDisabled === null) node.removeAttribute('aria-disabled');
    else node.setAttribute('aria-disabled', state.ariaDisabled);
}

/**
 * Apply (or lift) read-only mode on a rendered board surface. Returns the root
 * so calls can be chained. The banner is inserted once and removed on restore.
 */
export function setWorkspaceReadOnly(root, context = {}) {
    if (!root?.querySelectorAll) return root;
    const model = boardAccessModel(context);
    root.dataset.readonly = String(!model.canEdit);

    const nodes = root.querySelectorAll(EDIT_AFFORDANCE_SELECTOR);
    nodes.forEach((node) => {
        if (model.canEdit) {
            restore(node);
        } else {
            remember(node);
            node.disabled = true;
            node.setAttribute('aria-disabled', 'true');
        }
    });

    const existing = root.querySelector('[data-readonly-banner]');
    if (model.canEdit) {
        if (existing) existing.remove();
    } else {
        if (!existing) {
            root.insertBefore(
                renderReadOnlyBanner({ reason: model.reason, boardTitle: context.boardTitle || '' }),
                root.firstChild,
            );
        } else {
            const detail = existing.querySelector('.plexiboard-readonly-copy span');
            if (detail) {
                detail.textContent = context.boardTitle
                    ? `${model.reason} Changes to “${context.boardTitle}” are disabled.`
                    : model.reason;
            }
        }
    }
    return root;
}

/** True when a rendered surface is currently in read-only mode. */
export function isWorkspaceReadOnly(root) {
    return root?.dataset?.readonly === 'true';
}
