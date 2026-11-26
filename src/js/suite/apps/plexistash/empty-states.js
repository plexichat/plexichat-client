/**
 * PlexiStash empty states with clear calls to action.
 *
 * Three variants cover the file manager: an empty vault, a search that matched
 * nothing, and an item with no version history. All copy is inserted as text
 * nodes (never HTML) so a user-controlled search query cannot inject markup.
 */

export const STASH_EMPTY_STATES = Object.freeze({
    'no-items': {
        icon: 'vault',
        heading: 'Your Stash is empty',
        detail: 'Upload files, create a note, or add a link to start organizing your work.',
        action: 'Upload files',
    },
    'no-results': {
        icon: 'magnifying-glass',
        heading: 'No matching files',
        detail: 'Try a different search term or clear the filters to see everything again.',
        action: 'Clear search',
    },
    'no-versions': {
        icon: 'clock-counter-clockwise',
        heading: 'No version history yet',
        detail: 'Upload a new version to keep a restore point for this item.',
        action: 'Upload version',
    },
});

/**
 * Build an empty-state panel for a Stash surface.
 *
 * @param {{variant?: 'no-items'|'no-results'|'no-versions', query?: string,
 *   onAction?: () => void, context?: string}} [options]
 * @returns {HTMLElement}
 */
export function renderStashEmptyState({
    variant = 'no-items',
    query = '',
    onAction,
    context = '',
} = {}) {
    const config = STASH_EMPTY_STATES[variant] || STASH_EMPTY_STATES['no-items'];
    const root = document.createElement('div');
    root.className = `plexistash-empty plexisuite-empty-state plexistash-empty-${variant}`;
    root.dataset.stashEmpty = variant;
    root.setAttribute('role', 'status');

    const glyph = document.createElement('i');
    const safe = String(config.icon).replace(/^ph-/, '');
    glyph.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'vault'}`;
    glyph.setAttribute('aria-hidden', 'true');

    const copy = document.createElement('div');
    copy.className = 'plexistash-empty-copy';
    const heading = document.createElement('strong');
    heading.setAttribute('role', 'heading');
    heading.setAttribute('aria-level', '2');
    heading.textContent = config.heading;
    const detail = document.createElement('span');
    detail.textContent = config.detail;
    copy.append(heading, detail);

    if (variant === 'no-results' && query) {
        const queryLine = document.createElement('span');
        queryLine.className = 'plexistash-empty-query';
        queryLine.textContent = `No results for “${String(query).slice(0, 120)}”`;
        copy.appendChild(queryLine);
    }
    if (context) {
        const contextLine = document.createElement('span');
        contextLine.className = 'plexistash-empty-context';
        contextLine.textContent = context;
        copy.appendChild(contextLine);
    }

    const actions = document.createElement('div');
    actions.className = 'plexistash-empty-actions';
    if (typeof onAction === 'function') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-primary btn-sm plexistash-empty-action';
        button.textContent = config.action;
        button.addEventListener('click', onAction);
        actions.appendChild(button);
    }
    root.append(glyph, copy, actions);
    return root;
}
