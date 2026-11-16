/**
 * PlexiBoard full-page workspace surface.
 *
 * A board opens on its own suite route (not a floating chat modal). The surface
 * owns the header (title, back, share), a scoped loading state, a polite status
 * region, and the canvas host that the existing whiteboard adapter attaches to.
 * Later PlexiBoard features (presence, tools, history, read-only) mount their
 * controls into the same host.
 */

import { renderWorkspaceHeader } from '../../shared/workspace-header.js';
import { hideElementLoading, showElementLoading } from '../../../ui/dom-loading.js';
import { el, liveRegion } from './dom.js';

/**
 * Build the hash route for a board workspace. No `modal` parameter is ever
 * emitted: a full board is a route, while message-attached whiteboards keep
 * using the embedded adapter.
 * @param {string|number} boardId
 * @param {{serverId?: string|number|null, channelId?: string|number|null}} [context]
 */
export function boardWorkspaceRoute(boardId, context = {}) {
    const params = new URLSearchParams();
    params.set('app', 'plexiboard');
    params.set('artifact', String(boardId));
    if (context.serverId !== null && context.serverId !== undefined) params.set('server', String(context.serverId));
    if (context.channelId !== null && context.channelId !== undefined) params.set('channel', String(context.channelId));
    return `#${params.toString()}`;
}

/** True when a route/string represents the embedded modal flow. */
export function isModalBoardRoute(route) {
    return /(?:^|[?&])modal=1(?:&|$)/.test(String(route || ''));
}

/**
 * Toggle scoped loading on a rendered workspace.
 *
 * The loading overlay is scoped to the canvas host of the board being fetched,
 * `aria-busy` is set on that host, and the status is announced politely.
 *
 * @param {HTMLElement} root Workspace root returned by renderBoardWorkspace.
 * @param {boolean} loading
 * @param {string} [message]
 */
export function setBoardWorkspaceLoading(root, loading, message = 'Loading board…') {
    const host = root?.querySelector?.('.plexiboard-canvas-host');
    if (!host) return;
    host.setAttribute('aria-busy', String(Boolean(loading)));
    const live = root.querySelector('.plexiboard-live');
    if (loading) {
        showElementLoading(host, message);
        if (live) live.textContent = message;
    } else {
        hideElementLoading(host);
        if (live) live.textContent = 'Board ready';
    }
}

/**
 * Render the full board workspace.
 *
 * @param {Object} [options]
 * @param {{id?: string|number, title?: string, summary?: string, status?: string}} [options.board]
 * @param {Function} [options.onBack]
 * @param {Function} [options.onShare]
 * @param {boolean} [options.canShare]
 * @param {boolean} [options.loading]
 * @param {HTMLElement[]} [options.children] Extra controls to mount above the canvas.
 * @returns {HTMLElement}
 */
export function renderBoardWorkspace({
    board = {},
    onBack,
    onShare,
    canShare = true,
    loading = false,
    children = [],
} = {}) {
    const root = el('div', 'plexiboard-workspace');
    root.dataset.route = 'board';
    if (board.id !== null && board.id !== undefined) root.dataset.boardId = String(board.id);
    root.setAttribute('data-route-path', boardWorkspaceRoute(board.id ?? ''));

    const statusTone = String(board.status || 'live').toLowerCase() === 'offline' ? 'warning' : 'success';
    root.appendChild(renderWorkspaceHeader({
        title: board.title || 'Untitled board',
        subtitle: board.summary || 'Collaborative whiteboard',
        icon: 'chalkboard',
        chipLabel: 'Board',
        badge: { text: String(board.status || 'live'), tone: statusTone },
        onBack: typeof onBack === 'function' ? onBack : undefined,
        actions: canShare && typeof onShare === 'function'
            ? [{ label: 'Share', icon: 'share-network', onClick: () => onShare(board) }]
            : [],
    }));

    const controls = el('div', 'plexiboard-workspace-controls');
    for (const child of children) {
        if (child) controls.appendChild(child);
    }
    root.appendChild(controls);
    root.appendChild(liveRegion(''));

    const host = el('div', 'plexiboard-canvas-host');
    host.setAttribute('aria-label', `Board canvas: ${board.title || 'Untitled board'}`);
    root.appendChild(host);
    if (loading) setBoardWorkspaceLoading(root, true, 'Loading board…');
    return root;
}

/**
 * Mount the workspace into a suite container and attach the whiteboard editor
 * through the existing adapter. Returns handles for later feature mounting.
 *
 * @param {HTMLElement} container
 * @param {Object} board
 * @param {{onBack?: Function, onShare?: Function, canShare?: boolean, onError?: Function}} [options]
 * @returns {{root: HTMLElement, host: HTMLElement, announce: (text: string) => void}}
 */
export function mountBoardWorkspace(container, board, options = {}) {
    if (!container) return null;
    container.innerHTML = '';
    container.classList.add('plexiboard-workspace-container');

    const root = renderBoardWorkspace({
        board,
        onBack: options.onBack,
        onShare: options.onShare,
        canShare: options.canShare,
        loading: true,
    });
    container.appendChild(root);
    const host = root.querySelector('.plexiboard-canvas-host');
    const live = root.querySelector('.plexiboard-live');
    const announce = (text) => { if (live) live.textContent = text; };

    const opener = typeof window !== 'undefined' ? window.openWhiteboard : null;
    if (typeof opener !== 'function') {
        setBoardWorkspaceLoading(root, false);
        host.appendChild(el('p', 'plexiboard-workspace-notice', 'Board editor is still loading. Please try again.'));
        announce('Board editor unavailable');
        if (typeof options.onError === 'function') options.onError({ message: 'Board editor unavailable' });
        return { root, host, announce };
    }

    try {
        opener(board, { attachTo: host });
        setBoardWorkspaceLoading(root, false);
        announce('Board ready');
    } catch (error) {
        setBoardWorkspaceLoading(root, false);
        host.appendChild(el('p', 'plexiboard-workspace-notice', 'This board could not be opened.'));
        announce('Board could not be opened');
        if (typeof options.onError === 'function') options.onError(error);
    }
    return { root, host, announce };
}
