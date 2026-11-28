/**
 * PlexiBoard collaborator presence and connection-state indicators.
 *
 * Presence is ephemeral: a collaborator list plus a connection state produce a
 * compact avatar stack and a polite connection badge. User-supplied names are
 * only ever inserted as text, so they cannot become markup.
 */

import { el, icon } from './dom.js';

export const CONNECTION_STATES = Object.freeze(['live', 'reconnecting', 'offline']);

const CONNECTION_LABELS = {
    live: 'Live',
    reconnecting: 'Reconnecting…',
    offline: 'Offline',
};

const CONNECTION_ICONS = {
    live: 'wifi-high',
    reconnecting: 'arrows-clockwise',
    offline: 'wifi-slash',
};

/** Bound an untrusted connection string to one of the three states. */
export function normalizeConnection(value) {
    return CONNECTION_STATES.includes(value) ? value : 'offline';
}

/** @param {string} state */
export function connectionLabel(state) {
    return CONNECTION_LABELS[normalizeConnection(state)];
}

/** Hard cap on how many presence rows a single feed may contribute. */
const MAX_COLLABORATORS = 50;

/**
 * Normalize raw presence entries into a bounded view model.
 *
 * Presence is realtime, attacker-influenced data: a malformed or oversized
 * snapshot must not make the render path allocate an unbounded array of objects
 * (with per-entry string work) on every update. Rows are de-duplicated by user
 * id and the result is capped, mirroring `normalizeCursors`.
 *
 * @param {Object[]} list
 * @param {number} [max] Soft cap, itself bounded to `MAX_COLLABORATORS`.
 * @returns {{id: string, name: string, initials: string, isSelf: boolean, isIdle: boolean}[]}
 */
export function normalizeCollaborators(list, max = MAX_COLLABORATORS) {
    const requested = Number(max);
    const limit = Math.max(1, Math.min(
        MAX_COLLABORATORS,
        Number.isFinite(requested) ? Math.floor(requested) : MAX_COLLABORATORS,
    ));
    const seen = new Set();
    const result = [];
    for (const raw of Array.isArray(list) ? list : []) {
        if (!raw || (raw.id === undefined && raw.user_id === undefined && raw.userId === undefined)) continue;
        const id = String(raw.id ?? raw.user_id ?? raw.userId);
        if (!id || seen.has(id)) continue;
        const name = String(raw.name || raw.username || raw.display_name || 'Guest').trim() || 'Guest';
        const words = name.split(/\s+/).slice(0, 2);
        const initials = words.map((word) => word[0] || '').join('').toUpperCase().slice(0, 2) || '?';
        seen.add(id);
        result.push({
            id,
            name: name.slice(0, 80),
            initials,
            isSelf: Boolean(raw.is_self || raw.self || raw.isSelf),
            isIdle: String(raw.state || raw.presence || '').toLowerCase() === 'idle',
        });
        if (result.length >= limit) break;
    }
    return result;
}

/**
 * Render the connection badge. `aria-live="polite"` announces state changes.
 * @param {string} [state]
 * @returns {HTMLElement}
 */
export function renderConnectionIndicator(state = 'offline') {
    const normalized = normalizeConnection(state);
    const badge = el('span', 'plexiboard-connection');
    badge.dataset.connection = normalized;
    badge.setAttribute('role', 'status');
    badge.setAttribute('aria-live', 'polite');
    // The badge composes an icon and a text label. Announce the whole label
    // as one coherent state instead of a partial fragment (WCAG 4.1.3).
    badge.setAttribute('aria-atomic', 'true');
    badge.append(icon(CONNECTION_ICONS[normalized], 'plexiboard-connection-icon'));
    badge.appendChild(document.createTextNode(` ${CONNECTION_LABELS[normalized]}`));
    return badge;
}

/** Update an existing badge in place instead of rebuilding the whole surface. */
export function updateConnectionState(root, state) {
    const badge = root?.querySelector?.('.plexiboard-connection');
    if (!badge) return;
    const normalized = normalizeConnection(state);
    badge.dataset.connection = normalized;
    // Badges mounted by other surfaces must keep the same atomic guarantee;
    // the polite level and the painted copy are unchanged.
    if (badge.getAttribute?.('aria-atomic') !== 'true') badge.setAttribute('aria-atomic', 'true');
    const iconNode = badge.querySelector('i');
    if (iconNode) iconNode.className = `ph ph-${CONNECTION_ICONS[normalized]} plexiboard-connection-icon`;
    const lastChild = badge.lastChild;
    const label = ` ${CONNECTION_LABELS[normalized]}`;
    // Presence heartbeats call this with the same state repeatedly; rewriting
    // identical text would re-announce the polite badge. Gate on a real change.
    if (lastChild && lastChild.textContent !== label) lastChild.textContent = label;
}

/**
 * Render the collaborator stack (avatars + overflow count) and connection badge.
 *
 * @param {Object} [options]
 * @param {Object[]} [options.collaborators]
 * @param {string} [options.connection]
 * @param {number} [options.max] Maximum avatars before an overflow badge.
 * @param {(collaborator: Object) => void} [options.onCollaborator]
 * @returns {HTMLElement}
 */
export function renderCollaboratorPresence({
    collaborators = [],
    connection = 'offline',
    max = 5,
    onCollaborator,
} = {}) {
    const root = el('div', 'plexiboard-presence');
    const people = normalizeCollaborators(collaborators);
    const limit = Math.max(1, Math.min(10, Number(max) || 5));

    const stack = el('div', 'plexiboard-avatar-stack');
    stack.setAttribute('role', 'group');
    stack.setAttribute('aria-label', 'Collaborators');
    for (const person of people.slice(0, limit)) {
        const avatar = el('button', 'plexiboard-avatar');
        avatar.type = 'button';
        avatar.dataset.userId = person.id;
        avatar.title = `${person.name}${person.isSelf ? ' (you)' : ''}`;
        avatar.setAttribute('aria-label', avatar.title);
        avatar.classList.toggle('is-self', person.isSelf);
        avatar.classList.toggle('is-idle', person.isIdle);
        avatar.appendChild(document.createTextNode(person.initials));
        if (typeof onCollaborator === 'function') {
            avatar.addEventListener('click', () => onCollaborator(person));
        } else {
            avatar.disabled = true;
        }
        stack.appendChild(avatar);
    }
    if (people.length > limit) {
        stack.appendChild(el('span', 'plexiboard-avatar-overflow', `+${people.length - limit}`));
    }
    root.appendChild(stack);
    root.appendChild(renderConnectionIndicator(connection));
    return root;
}
