// Bulk action bar for launcher item lists.
//
// The stash file manager already ships pin/delete/download in its own
// selection bar. This launcher-owned bar layers the missing bulk operations —
// move, share, tag and export — on top of the same selection set, and keeps the
// command definitions and dispatch logic DOM-free apart from the renderer.

export const BULK_ACTIONS = Object.freeze([
    { id: 'move', label: 'Move', icon: 'folder-simple' },
    { id: 'share', label: 'Share', icon: 'share-network' },
    { id: 'tag', label: 'Tag', icon: 'tag' },
    { id: 'export', label: 'Export', icon: 'export' },
    { id: 'download', label: 'Download', icon: 'download-simple' },
    { id: 'pin', label: 'Pin', icon: 'push-pin' },
    { id: 'delete', label: 'Delete', icon: 'trash', danger: true },
]);

function safeIcon(name) {
    const value = String(name || 'squares-four').replace(/^ph-/, '');
    return /^[a-z0-9-]+$/.test(value) ? value : 'squares-four';
}

/**
 * Render a bulk action toolbar. Hidden when nothing is selected; every button
 * reports its action id through `onAction`.
 *
 * @param {{count?: number, actions?: Array, onAction?: Function, onClear?: Function}} [options]
 * @returns {HTMLElement}
 */
export function renderBulkActionBar({
    count = 0,
    actions = BULK_ACTIONS,
    onAction,
    onClear,
} = {}) {
    const bar = document.createElement('div');
    bar.className = 'plexisuite-bulk-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Bulk actions');
    bar.hidden = !count;

    const text = document.createElement('strong');
    text.className = 'plexisuite-bulk-count';
    text.dataset.bulkCount = '';
    // The bulk "N selected" counter is a status indicator; announce it rather
    // than only repainting the number (the bar is rebuilt on selection change).
    text.setAttribute('role', 'status');
    text.setAttribute('aria-live', 'polite');
    text.textContent = `${count} selected`;
    bar.appendChild(text);

    for (const action of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `plexisuite-bulk-btn${action.danger ? ' is-danger' : ''}`;
        button.dataset.action = action.id;
        button.setAttribute('aria-label', action.label);
        const icon = document.createElement('i');
        icon.className = `ph ph-${safeIcon(action.icon)}`;
        icon.setAttribute('aria-hidden', 'true');
        button.append(icon, document.createTextNode(` ${action.label}`));
        button.addEventListener('click', () => onAction?.(action.id));
        bar.appendChild(button);
    }

    if (typeof onClear === 'function') {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'plexisuite-bulk-btn plexisuite-bulk-clear';
        clear.dataset.action = 'clear';
        clear.textContent = 'Clear';
        clear.addEventListener('click', onClear);
        bar.appendChild(clear);
    }
    return bar;
}

function mergeTags(item, tag) {
    const existing = Array.isArray(item.tags) ? item.tags.filter(Boolean) : [];
    return existing.includes(tag) ? existing : existing.concat(tag);
}

/**
 * Execute a bulk action against the selected items. Dependencies are injected
 * so the dispatch logic is testable without the network layer. Moves, shares
 * and tags mutate metadata; export/download stream each item and do not change
 * the selection. `pin`/`delete` are intentionally left to the caller's existing
 * handlers (they already have confirmation and refresh semantics).
 *
 * @param {string} action
 * @param {Object} options
 * @param {Array} options.selected
 * @param {{updateStashItem?: Function, grantStashItem?: Function, downloadStashItem?: Function}} options.deps
 * @param {Function} [options.prompt]
 * @param {Function} [options.toast]
 * @returns {Promise<{handled: boolean, changed: boolean, count: number}>}
 */
export async function runBulkAction(action, {
    selected = [],
    deps = {},
    prompt,
    toast,
} = {}) {
    const items = Array.isArray(selected) ? selected : [];
    if (!items.length) return { handled: false, changed: false, count: 0 };
    const ask = typeof prompt === 'function'
        ? prompt
        : (message, value) => (typeof window !== 'undefined' ? window.prompt(message, value) : null);
    const notify = typeof toast === 'function'
        ? toast
        : (message, type) => {
            if (typeof window !== 'undefined') window.showToast?.(message, type);
        };

    const mutating = action === 'move' || action === 'share' || action === 'tag';
    if (mutating) {
        const prompts = {
            move: ['Move selected items to collection id:', ''],
            share: ['Share selected items with user/channel id:', ''],
            tag: ['Tag to apply to selected items:', ''],
        };
        const value = ask(...prompts[action]);
        if (value == null || !String(value).trim()) {
            return { handled: true, changed: false, count: 0 };
        }
        const input = String(value).trim();
        const call = async (item) => {
            if (action === 'tag') {
                return deps.updateStashItem?.(item.id, { tags: mergeTags(item, input) });
            }
            if (action === 'move') {
                return deps.updateStashItem?.(item.id, { collection_id: input });
            }
            return deps.grantStashItem?.(item.id, { principal_id: input, permission: 'read' });
        };
        const results = await Promise.all(items.map(call));
        const failed = results.filter((result) => result?.error).length;
        if (failed) notify(`${failed} of ${items.length} items could not be updated`, 'error');
        else notify(`${items.length} item${items.length === 1 ? '' : 's'} updated`, 'success');
        return { handled: true, changed: !failed, count: items.length };
    }

    if (action === 'export' || action === 'download') {
        const results = await Promise.all(items.map((item) => deps.downloadStashItem?.(item)));
        const failed = results.filter((result) => result === false || result?.error).length;
        if (failed) notify(`${failed} of ${items.length} item${items.length === 1 ? '' : 's'} could not be exported`, 'error');
        else notify(`${items.length} item${items.length === 1 ? '' : 's'} exported`, 'success');
        return { handled: true, changed: false, count: items.length };
    }

    return { handled: false, changed: false, count: 0 };
}
