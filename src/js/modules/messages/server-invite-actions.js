/**
 * Actions for the buttons rendered inside a server-invite embed.
 *
 * renderServerInviteEmbed() renders an "Already Joined" button carrying the
 * server id, but the click handler lived in the pre-refactor message auto-render
 * path and was dropped when message rendering was consolidated: the button was
 * left as a dead control that did nothing when a member clicked it. Both render
 * paths call this helper so the action exists everywhere the embed appears.
 *
 * DOM-light on purpose: the helper only needs querySelectorAll and
 * addEventListener, so its behaviour is unit-testable with plain stubs instead
 * of a happy-dom DOM deep-diff.
 */

/** Marks a button whose listener is installed, so a re-render cannot double-bind. */
const BOUND_FLAG = 'openServerBound';

/**
 * Wire the "Already Joined" buttons inside a container to open their server.
 *
 * @param {{querySelectorAll: (selector: string) => Iterable<*>}} container
 * @param {(serverId: string) => void} openServer
 * @returns {number} how many buttons were newly bound
 */
export function bindOpenServerButtons(container, openServer) {
    if (!container || typeof container.querySelectorAll !== 'function') return 0;
    let bound = 0;
    for (const btn of container.querySelectorAll('.open-server-btn') || []) {
        if (!btn || typeof btn.addEventListener !== 'function') continue;
        const dataset = btn.dataset;
        if (dataset?.[BOUND_FLAG] === 'true') continue;
        if (dataset) dataset[BOUND_FLAG] = 'true';
        btn.addEventListener('click', (event) => {
            // The row itself is clickable; opening the server must not also
            // trigger the row-level action.
            event?.stopPropagation?.();
            const serverId = dataset?.serverId;
            if (serverId && typeof openServer === 'function') openServer(serverId);
        });
        bound += 1;
    }
    return bound;
}
