/**
 * PlexiBoard home search and ownership filters.
 *
 * Free-text matching reuses the shared suite `filterByText` helper; ownership
 * filtering is local and explicit (mine / shared / pinned). The renderer builds
 * a search field and a filter select without reaching into the API or shell.
 */

import { filterByText } from '../../shared/search.js';
import { normalizeBoard } from './boards.js';
import { el, icon } from './dom.js';

/** @type {{id: string, label: string}[]} Ownership filter options, in order. */
export const BOARD_OWNERSHIP_FILTERS = Object.freeze([
    Object.freeze({ id: 'all', label: 'All boards' }),
    Object.freeze({ id: 'mine', label: 'Owned by me' }),
    Object.freeze({ id: 'shared', label: 'Shared with me' }),
    Object.freeze({ id: 'pinned', label: 'Pinned' }),
]);

const OWNERSHIP_IDS = new Set(BOARD_OWNERSHIP_FILTERS.map((filter) => filter.id));

/** Bound an untrusted ownership id to a known filter. */
export function normalizeOwnership(value) {
    return OWNERSHIP_IDS.has(value) ? value : 'all';
}

/**
 * Filter a board list by free text and ownership.
 *
 * @param {Object[]} boards Raw or normalized board rows.
 * @param {{search?: string, ownership?: string, currentUserId?: string|number|null}} [options]
 * @returns {Object[]} normalized boards matching the filters
 */
export function filterBoards(boards, { search = '', ownership = 'all', currentUserId = null } = {}) {
    const normalized = (Array.isArray(boards) ? boards : [])
        .map(normalizeBoard)
        .filter(Boolean);
    const textMatches = filterByText(normalized, search, ['title', 'summary', 'ownerLabel']);
    const mode = normalizeOwnership(ownership);
    if (mode === 'mine') {
        return textMatches.filter((board) => (
            currentUserId !== null && currentUserId !== undefined
            && board.ownerId !== null
            && String(board.ownerId) === String(currentUserId)
        ));
    }
    if (mode === 'shared') return textMatches.filter((board) => board.shared);
    if (mode === 'pinned') return textMatches.filter((board) => board.pinned);
    return textMatches;
}

/**
 * Render the board search toolbar: a search input and an ownership select.
 *
 * @param {Object} [options]
 * @param {string} [options.search]
 * @param {string} [options.ownership]
 * @param {{id: string, label: string}[]} [options.filters]
 * @param {(value: string) => void} [options.onSearch]
 * @param {(value: string) => void} [options.onOwnership]
 * @returns {HTMLElement}
 */
export function renderBoardSearch({
    search = '',
    ownership = 'all',
    filters = BOARD_OWNERSHIP_FILTERS,
    onSearch,
    onOwnership,
} = {}) {
    const root = el('div', 'plexiboard-search');
    root.dataset.boardSearch = '';

    const searchWrap = el('div', 'plexiboard-search-field');
    searchWrap.appendChild(icon('magnifying-glass'));
    const input = el('input', 'plexiboard-search-input');
    input.type = 'search';
    input.value = String(search || '');
    input.placeholder = 'Search boards';
    input.setAttribute('aria-label', 'Search boards');
    if (typeof onSearch === 'function') {
        input.addEventListener('input', () => onSearch(input.value));
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                input.value = '';
                onSearch('');
            }
        });
    }
    searchWrap.appendChild(input);
    root.appendChild(searchWrap);

    const select = el('select', 'plexiboard-ownership');
    select.setAttribute('aria-label', 'Filter boards by ownership');
    const mode = normalizeOwnership(ownership);
    for (const filter of filters) {
        const option = el('option', '', filter.label);
        option.value = filter.id;
        select.appendChild(option);
    }
    // Set the value once after appending: browsers and happy-dom both resolve
    // the selected option from the select, not from detached option flags.
    select.value = mode;
    if (typeof onOwnership === 'function') {
        select.addEventListener('change', () => onOwnership(select.value));
    }
    root.appendChild(select);
    return root;
}

/** A polite result-count line for the search surface. */
export function renderBoardSearchStatus(count = 0) {
    const status = el('span', 'plexiboard-search-status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = `${count} board${count === 1 ? '' : 's'}`;
    return status;
}
