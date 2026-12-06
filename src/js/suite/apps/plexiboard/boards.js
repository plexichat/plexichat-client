/**
 * PlexiBoard board model + home surface.
 *
 * The board is a whiteboard artifact. These helpers normalize the loose
 * artifact shape into a predictable board view model, group boards into the
 * recent / pinned / shared home sections, and render the home cards and the
 * empty state. All logic is pure or callback-driven DOM so it is unit-testable
 * without the launcher, the API layer, or window globals.
 */

import { button, el, icon } from './dom.js';
import { syncSectionCount } from './section-count-aria.js';

/**
 * @typedef {Object} Board
 * @property {string|number} id
 * @property {string} title
 * @property {string|null} summary
 * @property {string|null} updatedAt
 * @property {string|null} ownerId
 * @property {string|null} ownerLabel
 * @property {boolean} pinned
 * @property {boolean} shared
 * @property {string|null} scope
 * @property {string|null} capabilityState
 */

const BOARD_SCOPES = new Set(['personal', 'conversation', 'server']);

/**
 * Bounded LRU memo for the timestamp parser.
 *
 * `groupBoards()` parses each board's `updatedAt` to sort it, and the suite
 * home / PlexiBoard home re-group the same list on every search keystroke and
 * every gateway refresh. Parsing is a pure function of a primitive input, so a
 * value -> epoch cache lets those repeated derivations become map lookups.
 *
 * Invariants that keep this safe:
 *  - Only primitive string/number inputs are cached. Objects (which could have
 *    a valueOf that changes) bypass the memo and take the original path.
 *  - The key includes the input type, so the string "750" and the number 750
 *    cannot share an entry even though both resolve to the same epoch.
 *  - The cache is capped and LRU, so a hostile feed of unique timestamps cannot
 *    grow memory without bound. A changed value is a different key and can
 *    never return a stale epoch. No user/session data is held, only scalars.
 */
export const BOARD_TIMESTAMP_CACHE_CAP = 256;
export const boardTimestampCache = new Map();
export const boardTimestampStats = { hits: 0, misses: 0, evictions: 0 };

function boardTimestampUncached(value) {
    if (value === null || value === undefined || value === '') return 0;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
}

/** Parse a numeric epoch, a numeric string, or an ISO date into a timestamp. */
export function boardTimestamp(value) {
    if (typeof value !== 'string' && typeof value !== 'number') {
        return boardTimestampUncached(value);
    }
    const key = typeof value + ':' + String(value);
    const hit = boardTimestampCache.get(key);
    if (hit !== undefined) {
        boardTimestampStats.hits += 1;
        // Refresh recency without changing the (immutable) cached value.
        boardTimestampCache.delete(key);
        boardTimestampCache.set(key, hit);
        return hit;
    }
    boardTimestampStats.misses += 1;
    const result = boardTimestampUncached(value);
    if (boardTimestampCache.size >= BOARD_TIMESTAMP_CACHE_CAP) {
        const oldest = boardTimestampCache.keys().next().value;
        if (oldest !== undefined) {
            boardTimestampCache.delete(oldest);
            boardTimestampStats.evictions += 1;
        }
    }
    boardTimestampCache.set(key, result);
    return result;
}

/** Test/maintenance helper: drop every memoized timestamp and reset counters. */
export function clearBoardTimestampCache() {
    boardTimestampCache.clear();
    boardTimestampStats.hits = 0;
    boardTimestampStats.misses = 0;
    boardTimestampStats.evictions = 0;
}

/**
 * Normalize a raw whiteboard artifact into a board view model.
 * Returns null for entries that cannot be addressed (no id).
 * @param {Object} raw
 * @returns {Board|null}
 */
export function normalizeBoard(raw) {
    if (!raw || typeof raw !== 'object' || raw.id === null || raw.id === undefined) return null;
    const title = String(raw.title || raw.name || '').trim() || 'Untitled board';
    const sharedWith = Array.isArray(raw.shared_with) ? raw.shared_with : [];
    const scope = BOARD_SCOPES.has(raw.scope) ? raw.scope : null;
    return {
        id: raw.id,
        title,
        summary: raw.summary || raw.description || null,
        updatedAt: raw.updated_at || raw.updatedAt || raw.created_at || raw.createdAt || null,
        ownerId: raw.owner_id || raw.ownerId || raw.author_id || raw.authorId || null,
        ownerLabel: raw.ownerLabel || raw.author || raw.owner_name || null,
        pinned: Boolean(raw.pinned || raw.is_pinned),
        shared: Boolean(raw.shared || raw.is_shared) || sharedWith.length > 0,
        scope,
        capabilityState: raw.capabilityState || raw.capability_state || null,
    };
}

/**
 * Split a flat board list into the three home sections. Recent boards are
 * sorted newest first; a board can legitimately appear in more than one
 * section (a pinned board is still recent).
 * @param {Object[]} boards
 * @returns {{recent: Board[], pinned: Board[], shared: Board[]}}
 */
export function groupBoards(boards = []) {
    const normalized = (Array.isArray(boards) ? boards : [])
        .map(normalizeBoard)
        .filter(Boolean);
    // Parse each timestamp exactly once per call. The old comparator parsed
    // both operands on every comparison (O(n log n) Date.parse calls, and the
    // dominant cost of re-grouping a large board list). Decorating first makes
    // the sort O(n log n) cheap numeric comparisons and O(n) parses. The
    // decorated entries are temporary; the returned boards are the same
    // normalized objects, so output is byte-for-byte identical to before.
    const decorated = normalized.map((board) => ({
        board,
        stamp: boardTimestamp(board.updatedAt),
    }));
    decorated.sort((a, b) => b.stamp - a.stamp);
    return {
        recent: decorated.map((entry) => entry.board),
        pinned: normalized.filter((board) => board.pinned),
        shared: normalized.filter((board) => board.shared),
    };
}

/** True when at least one home section has content. */
export function hasAnyBoards(groups = {}) {
    return Boolean(
        (groups.recent?.length || 0)
        + (groups.pinned?.length || 0)
        + (groups.shared?.length || 0),
    );
}

/**
 * Bounded LRU of formatted board-card dates.
 *
 * `boardMetaLine` runs once per rendered board card, and home re-renders
 * (search keystrokes, gateway refreshes, presence ticks) paint the same
 * boards again. `Date.prototype.toLocaleDateString()` constructs a fresh
 * Intl.DateTimeFormat on every call, so formatting an unchanged board's
 * `updatedAt` on every pass repeated that constructor work for every card.
 * The formatted string is a pure function of the already-memoized numeric
 * stamp, so cache it by that scalar key. The cache is capped and LRU, holds
 * no user/session data, and locale/timezone are page-lifetime constants (the
 * same assumption as ui/format.js). `clearBoardMetaDateCache()` is the reset
 * seam for the rare locale change. Only the derived string is cached, never
 * a raw board object, so a changed timestamp is a different key and can never
 * return a stale date.
 */
export const BOARD_META_DATE_CACHE_CAP = 256;
export const boardMetaDateCache = new Map();
export const boardMetaDateStats = { hits: 0, misses: 0, evictions: 0 };

/** Diagnostics/maintenance seam: drop every cached board meta date. */
export function clearBoardMetaDateCache() {
    boardMetaDateCache.clear();
    boardMetaDateStats.hits = 0;
    boardMetaDateStats.misses = 0;
    boardMetaDateStats.evictions = 0;
}

function cachedBoardMetaDate(stamp) {
    const key = String(stamp);
    const hit = boardMetaDateCache.get(key);
    if (hit !== undefined) {
        boardMetaDateStats.hits += 1;
        boardMetaDateCache.delete(key);
        boardMetaDateCache.set(key, hit); // most-recently-used at the tail
        return hit;
    }
    boardMetaDateStats.misses += 1;
    let formatted;
    try {
        formatted = new Date(stamp).toLocaleDateString();
    } catch {
        formatted = '';
    }
    if (boardMetaDateCache.size >= BOARD_META_DATE_CACHE_CAP) {
        const oldest = boardMetaDateCache.keys().next().value;
        if (oldest !== undefined) {
            boardMetaDateCache.delete(oldest);
            boardMetaDateStats.evictions += 1;
        }
    }
    boardMetaDateCache.set(key, formatted);
    return formatted;
}

/** One-line metadata string for a board card. */
export function boardMetaLine(board) {
    const parts = [];
    if (board.ownerLabel) parts.push(board.ownerLabel);
    if (board.scope) parts.push(board.scope);
    if (board.shared) parts.push('shared');
    if (board.updatedAt) {
        const stamp = boardTimestamp(board.updatedAt);
        if (stamp > 0) {
            try {
                parts.push(cachedBoardMetaDate(stamp));
            } catch {
                /* malformed timestamps are skipped */
            }
        }
    }
    return parts.join(' · ');
}

/**
 * Render one board card: a main open button plus an optional pin toggle.
 * The pin control is a sibling (not a nested button) to keep the markup valid.
 * @param {Board} board
 * @param {{onOpen?: Function, onTogglePin?: Function}} [handlers]
 * @returns {HTMLElement}
 */
export function renderBoardCard(board, { onOpen, onTogglePin } = {}) {
    const wrap = el('div', 'plexiboard-card');
    wrap.dataset.boardId = String(board.id);

    const main = el('button', 'plexiboard-card-main');
    main.type = 'button';
    main.setAttribute('aria-label', `Open board ${board.title}`);
    const iconNode = icon('chalkboard', 'plexiboard-card-icon');
    const copy = el('span', 'plexiboard-card-copy');
    copy.append(
        el('strong', 'plexiboard-card-title', board.title),
        el('span', 'plexiboard-card-summary', board.summary || 'Whiteboard'),
    );
    const meta = el('span', 'plexiboard-card-meta', boardMetaLine(board));
    copy.appendChild(meta);
    main.append(iconNode, copy);
    if (typeof onOpen === 'function') main.addEventListener('click', () => onOpen(board));
    wrap.appendChild(main);

    if (typeof onTogglePin === 'function') {
        const pin = button(board.pinned ? 'Unpin' : 'Pin', 'push-pin', () => onTogglePin(board), 'plexiboard-card-pin');
        pin.setAttribute('aria-pressed', String(Boolean(board.pinned)));
        pin.setAttribute('aria-label', `${board.pinned ? 'Unpin' : 'Pin'} board ${board.title}`);
        wrap.appendChild(pin);
    }

    if (board.shared) {
        const shared = el('span', 'plexiboard-card-shared');
        shared.append(icon('users-three'), document.createTextNode(' Shared'));
        wrap.appendChild(shared);
    }
    return wrap;
}

/**
 * Render one home section (heading + count + cards, or an inline hint).
 * @param {Object} options
 * @returns {HTMLElement}
 */
export function renderBoardSection({
    id,
    label,
    icon: iconName = 'squares-four',
    boards = [],
    emptyLabel = 'Nothing here yet.',
    onOpen,
    onTogglePin,
} = {}) {
    const section = el('section', 'plexiboard-section');
    section.dataset.section = id || '';
    section.setAttribute('aria-label', label || 'Boards');
    const head = el('div', 'plexiboard-section-head');
    head.append(icon(iconName), el('h3', '', label || 'Boards'));
    const count = el('span', 'plexiboard-section-count');
    syncSectionCount(count, label || 'Boards', boards.length);
    head.appendChild(count);
    section.appendChild(head);

    if (!boards.length) {
        section.appendChild(el('p', 'plexiboard-section-empty', emptyLabel));
        return section;
    }
    const list = el('div', 'plexiboard-board-list');
    for (const board of boards) {
        list.appendChild(renderBoardCard(board, { onOpen, onTogglePin }));
    }
    section.appendChild(list);
    return section;
}

/**
 * Render the empty state shown when the user has no boards at all.
 * @param {{canCreate?: boolean, onCreate?: Function}} [options]
 */
export function renderBoardEmptyState({ canCreate = true, onCreate } = {}) {
    const empty = el('div', 'plexiboard-empty-state');
    empty.append(icon('chalkboard-simple', 'plexiboard-empty-icon'));
    empty.append(el('strong', '', 'No boards yet'));
    empty.append(el('span', '', 'Create a board or start from a template to get started.'));
    if (canCreate && typeof onCreate === 'function') {
        empty.appendChild(button('New board', 'plus', onCreate, 'plexiboard-empty-create'));
    }
    return empty;
}

/**
 * Render the full PlexiBoard home surface.
 *
 * @param {Object} [options]
 * @param {Object[]} [options.boards] Raw board list; grouped internally when
 *   the explicit `sections` are not supplied.
 * @param {{recent: Board[], pinned: Board[], shared: Board[]}} [options.sections]
 * @param {HTMLElement} [options.toolbar] Optional search/create toolbar inserted
 *   under the heading (wired in by later home features).
 * @param {Function} [options.onOpen]
 * @param {Function} [options.onTogglePin]
 * @param {Function} [options.onCreate]
 * @returns {HTMLElement}
 */
export function renderBoardHome({
    boards = [],
    sections,
    toolbar,
    onOpen,
    onTogglePin,
    onCreate,
} = {}) {
    const root = el('div', 'plexiboard-home');
    root.dataset.app = 'plexiboard';

    const heading = el('div', 'plexiboard-home-heading');
    heading.append(icon('chalkboard', 'plexiboard-home-icon'));
    const copy = el('div', 'plexiboard-home-copy');
    copy.append(
        el('h2', '', 'PlexiBoard'),
        el('p', '', 'Find a board or start something new.'),
    );
    heading.appendChild(copy);
    root.appendChild(heading);

    if (toolbar) root.appendChild(toolbar);

    const groups = sections || groupBoards(boards);
    if (!hasAnyBoards(groups)) {
        root.appendChild(renderBoardEmptyState({ onCreate }));
        return root;
    }

    const body = el('div', 'plexiboard-home-body');
    body.append(
        renderBoardSection({
            id: 'recent',
            label: 'Recent boards',
            icon: 'clock-counter-clockwise',
            boards: groups.recent || [],
            emptyLabel: 'No recent boards.',
            onOpen,
            onTogglePin,
        }),
        renderBoardSection({
            id: 'pinned',
            label: 'Pinned boards',
            icon: 'push-pin',
            boards: groups.pinned || [],
            emptyLabel: 'Pin a board to keep it here.',
            onOpen,
            onTogglePin,
        }),
        renderBoardSection({
            id: 'shared',
            label: 'Shared with me',
            icon: 'users-three',
            boards: groups.shared || [],
            emptyLabel: 'Boards shared with you will appear here.',
            onOpen,
            onTogglePin,
        }),
    );
    root.appendChild(body);
    return root;
}
