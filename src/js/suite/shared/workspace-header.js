/**
 * Shared workspace header renderer for full-page suite workspaces.
 *
 * One implementation of the Rename/Delete/Back header + export controls that
 * the PlexiScript / PlexiBoard / PlexiScribe workspaces previously each
 * rendered by hand. Exports collapse into a single "Export ▾" dropdown menu
 * instead of a row of buttons.
 *
 * @module suite/shared/workspace-header
 */

import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../../ui/history-dismiss.js';
import { createOverlayLayer } from './overlay-stack.js';

/** Shared history-dismiss registry key for the export dropdown. */
const HISTORY_DISMISS_KEY = 'suite-export-dropdown';

/** Sequence for unique export-menu ids when several headers coexist. */
let exportMenuSeq = 0;

const SAFE_ICON = /^[a-z0-9-]+$/;

function icon(name) {
    const node = document.createElement('i');
    const safe = SAFE_ICON.test(String(name || '')) ? String(name) : 'file';
    node.className = `ph ph-${safe}`;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

function el(tag, className = '', text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
}

/**
 * Build a single "Export ▾" dropdown menu button from an export format list.
 *
 * @param {Array<{id: string, label: string}>} formats Export formats.
 * @param {(format: {id: string, label: string}) => void} onExport Invoked with
 *   the chosen format; the menu closes first so long exports never block UI.
 * @returns {HTMLElement}
 */
export function renderExportDropdown(formats, onExport) {
    const wrapper = el('div', 'plexisuite-export-dropdown');

    const toggle = el('button', 'btn btn-secondary btn-sm');
    toggle.type = 'button';
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(icon('download-simple'));
    toggle.appendChild(document.createTextNode(' Export '));
    toggle.appendChild(icon('caret-down'));
    wrapper.appendChild(toggle);

    const menu = el('div', 'plexisuite-export-menu hidden');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Export formats');
    // Name the whole menu panel on the toggle from construction: the
    // disclosure announces expanded state but previously never said which
    // panel it controls, and the menu carried no id to name.
    exportMenuSeq += 1;
    menu.id = `plexisuite-export-menu-${exportMenuSeq}`;
    toggle.setAttribute('aria-controls', menu.id);
    for (const format of formats) {
        const item = el('button', 'plexisuite-export-item', format.label);
        item.type = 'button';
        item.setAttribute('role', 'menuitem');
        item.addEventListener('click', () => {
            // Hide first so long exports never block UI, but hold the Back
            // guard while the export runs, then release it in a finally: a
            // synchronous navigation in onExport pushes its route entry
            // above the marker, so the guard leaves the marker alone instead
            // of popping back over it (the app-picker pattern), and a
            // throwing export can never strand the guard.
            closeMenu(false, { releaseGuard: false });
            try {
                if (typeof onExport === 'function') onExport(format);
            } finally {
                if (menu.classList.contains('hidden')) {
                    unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
                }
            }
        });
        menu.appendChild(item);
    }
    wrapper.appendChild(menu);

    // A role="menu" must be dismissible with Escape and hand focus back to
    // the trigger. The keydown listener lives only while the menu is open, so
    // repeated open/close cycles cannot accumulate handlers. It joins the
    // shared suite overlay stack: while the command palette or cheatsheet is
    // stacked above, Escape belongs to that surface, not to this menu.
    const menuLayer = createOverlayLayer('suite-export-menu');

    function onKeydown(event) {
        if (event.key !== 'Escape' || menu.classList.contains('hidden')) return;
        if (!menuLayer.claimEscape(event)) return;
        closeMenu(true);
    }

    // Every close path funnels through here (Escape, toggle, outside click,
    // item pick, Back dismissal): drop the Back guard so its marker entry is
    // popped without replaying navigation. On a Back dismissal the guard has
    // already cleared the registry, so unregistering is a no-op there. Pick
    // paths pass releaseGuard:false and release after the export runs.
    function closeMenu(restoreFocus = false, { releaseGuard = true } = {}) {
        menuLayer.close();
        if (releaseGuard) unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
        menu.classList.add('hidden');
        toggle.setAttribute('aria-expanded', 'false');
        document.removeEventListener('click', onDocClick, true);
        document.removeEventListener('keydown', onKeydown, true);
        if (restoreFocus) toggle.focus();
    }

    function openMenu() {
        menuLayer.open();
        menu.classList.remove('hidden');
        toggle.setAttribute('aria-expanded', 'true');
        document.addEventListener('click', onDocClick, true);
        document.addEventListener('keydown', onKeydown, true);
        // Arm the Back guard on reveal: Back closes the menu (focus returns
        // to the trigger like Escape, via closeMenu(true)) instead of
        // replaying the suite hash route underneath it. closeMenu()
        // unregisters.
        registerHistoryDismiss(HISTORY_DISMISS_KEY, () => closeMenu(true));
    }

    function onDocClick(event) {
        if (wrapper.contains(event.target)) return;
        closeMenu();
    }

    toggle.addEventListener('click', () => {
        if (menu.classList.contains('hidden')) openMenu();
        else closeMenu();
    });

    return wrapper;
}

/**
 * Render a full workspace header row.
 *
 * @param {Object} [options]
 * @param {string} [options.title] Item title (h3).
 * @param {string} [options.subtitle] Optional summary line under the title.
 * @param {string} [options.icon] Phosphor icon name for the app chip.
 * @param {string} [options.chipLabel] App label shown in the chip next to the title.
 * @param {{text: string, tone?: string}} [options.badge] Status badge.
 * @param {Function} [options.onBack] Back button handler (button omitted when absent).
 * @param {Array<{label: string, icon?: string, className?: string, onClick: Function}>} [options.actions]
 *   Header action buttons (Rename/Delete/...).
 * @param {Array<{id: string, label: string}>} [options.exports] Export formats,
 *   rendered as ONE "Export ▾" dropdown (omitted when empty).
 * @param {Function} [options.onExport] Invoked with the chosen export format.
 * @returns {HTMLElement} The ``.plexisuite-workspace-heading`` element.
 */
export function renderWorkspaceHeader({
    title,
    subtitle,
    icon: iconName,
    chipLabel,
    badge,
    onBack,
    actions = [],
    exports = [],
    onExport,
} = {}) {
    const header = el('div', 'plexisuite-workspace-heading');

    if (typeof onBack === 'function') {
        const back = el('button', 'btn btn-secondary');
        back.type = 'button';
        back.append(icon('arrow-left'));
        back.appendChild(document.createTextNode(' Back'));
        back.addEventListener('click', () => onBack());
        header.appendChild(back);
    }

    const headingCopy = el('div');
    const titleLine = el('div', 'plexisuite-workspace-title-line');
    if (chipLabel) {
        const appChip = el('span', 'plexisuite-workspace-app-chip');
        if (iconName) appChip.appendChild(icon(iconName));
        appChip.appendChild(document.createTextNode(` ${chipLabel}`));
        titleLine.appendChild(appChip);
    }
    if (title !== undefined && title !== null) {
        titleLine.appendChild(el('h3', '', title));
    }
    headingCopy.appendChild(titleLine);
    if (subtitle) headingCopy.appendChild(el('p', 'plexisuite-workspace-subtitle', subtitle));
    header.appendChild(headingCopy);

    if (badge?.text) {
        header.appendChild(el(
            'span',
            `plexisuite-status-badge is-${badge.tone || 'muted'}`,
            badge.text,
        ));
    }

    if (actions.length || exports.length) {
        const actionBar = el('div', 'plexisuite-workspace-actions');
        for (const action of actions) {
            const btn = el('button', `btn btn-secondary${action.className ? ` ${action.className}` : ''}`);
            btn.type = 'button';
            if (action.icon) btn.append(icon(action.icon));
            btn.appendChild(document.createTextNode(` ${action.label}`));
            btn.addEventListener('click', () => action.onClick());
            actionBar.appendChild(btn);
        }
        if (exports.length) {
            actionBar.appendChild(renderExportDropdown(exports, onExport));
        }
        header.appendChild(actionBar);
    }

    return header;
}
