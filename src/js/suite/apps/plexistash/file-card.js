/**
 * Accessible PlexiStash file cards and sortable list headers.
 *
 * Cards are keyboard operable, expose selection state through ``aria-selected``
 * and carry an explicit ``aria-label``. Column headers are real buttons with
 * ``aria-sort`` so assistive tech can announce the active sort direction.
 */

/** Default sortable columns for the list view. */
export const SORTABLE_COLUMNS = Object.freeze([
    { key: 'name', label: 'Name' },
    { key: 'modified', label: 'Last modified' },
    { key: 'size', label: 'Size' },
]);

/**
 * Resolve the next sort state when a header is activated. Clicking the active
 * column flips direction; clicking another column starts ascending.
 * @returns {{key: string, direction: 'ascending'|'descending'}}
 */
export function getNextSort(currentKey, currentDirection, key) {
    if (currentKey === key) {
        return { key, direction: currentDirection === 'ascending' ? 'descending' : 'ascending' };
    }
    return { key, direction: 'ascending' };
}

/** Accessibility label for a file item. */
export function fileCardLabel(item, { selected = false } = {}) {
    const title = String(item?.title || 'Untitled item');
    const type = String(item?.item_type || 'file');
    return `${title}, ${type}${selected ? ', selected' : ''}`;
}

function icon(name) {
    const node = document.createElement('i');
    const safe = String(name || 'file').replace(/^ph-/, '');
    node.className = `ph ph-${/^[a-z0-9-]+$/.test(safe) ? safe : 'file'}`;
    node.setAttribute('aria-hidden', 'true');
    return node;
}

/**
 * Build one accessible file card.
 *
 * @param {{item?: Object, selected?: boolean, thumbnail?: HTMLElement,
 *   onActivate?: (item: Object) => void,
 *   onSelect?: (id: string|number, selected: boolean) => void}} [options]
 * @returns {HTMLElement}
 */
export function createAccessibleFileCard({
    item = {},
    selected = false,
    thumbnail = null,
    onActivate,
    onSelect,
} = {}) {
    const card = document.createElement('article');
    card.className = 'plexistash-file-card plexisuite-domain-card';
    card.dataset.itemId = String(item.id ?? '');
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', String(Boolean(selected)));
    card.setAttribute('aria-label', fileCardLabel(item, { selected }));
    card.tabIndex = selected ? 0 : -1;
    if (selected) card.classList.add('is-selected');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'plexistash-select';
    checkbox.dataset.stashSelect = '';
    checkbox.dataset.itemId = String(item.id ?? '');
    checkbox.checked = Boolean(selected);
    checkbox.setAttribute('aria-label', `Select ${item.title || 'item'}`);
    checkbox.addEventListener('click', (event) => event.stopPropagation());
    checkbox.addEventListener('change', () => {
        card.setAttribute('aria-selected', String(checkbox.checked));
        card.classList.toggle('is-selected', checkbox.checked);
        onSelect?.(item.id, checkbox.checked);
    });
    card.appendChild(checkbox);

    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'plexistash-file-main';
    primary.setAttribute('aria-label', `Preview ${item.title || 'untitled item'}`);
    primary.appendChild(thumbnail || icon(item.item_type === 'note' ? 'note' : 'file'));
    const copy = document.createElement('span');
    copy.className = 'plexistash-file-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled';
    copy.appendChild(title);
    primary.appendChild(copy);
    primary.addEventListener('click', () => onActivate?.(item));
    card.appendChild(primary);

    // Enter/Space activation on the focused card, mirroring the inner button.
    card.addEventListener('keydown', (event) => {
        if (event.target !== card) return;
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onActivate?.(item);
        }
    });

    return card;
}

/**
 * Render a sortable column header row for the Stash list view.
 *
 * @param {{columns?: Array<{key: string, label: string}>, sort?: string,
 *   direction?: 'ascending'|'descending',
 *   onSort?: (key: string, direction: string) => void}} [options]
 * @returns {HTMLElement}
 */
export function createSortableHeader({
    columns = SORTABLE_COLUMNS,
    sort = 'modified',
    direction = 'descending',
    onSort,
} = {}) {
    const row = document.createElement('div');
    row.className = 'plexistash-sort-header';
    row.setAttribute('role', 'row');
    row.setAttribute('aria-label', 'Sort files by column');

    for (const column of columns) {
        const cell = document.createElement('div');
        cell.className = 'plexistash-sort-header-cell';
        cell.setAttribute('role', 'columnheader');
        const active = column.key === sort;
        cell.setAttribute('aria-sort', active ? direction : 'none');

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plexistash-sort-header-btn';
        button.dataset.sortKey = column.key;
        button.textContent = column.label;
        button.setAttribute('aria-label', `Sort by ${column.label}`);
        if (active) button.classList.add('is-active');
        const arrow = document.createElement('span');
        arrow.className = 'plexistash-sort-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = active ? (direction === 'ascending' ? '↑' : '↓') : '';
        button.appendChild(arrow);
        button.addEventListener('click', () => {
            const next = getNextSort(sort, direction, column.key);
            onSort?.(next.key, next.direction);
        });
        cell.appendChild(button);
        row.appendChild(cell);
    }
    return row;
}
