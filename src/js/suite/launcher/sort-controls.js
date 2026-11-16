// Visible sort controls for launcher item lists.
//
// The launcher already sorts stash items through `sortStashItems(items, sort)`
// in home-view.js; this module supplies the visible, accessible control that
// drives that function's `sort` argument and bounds the values it can receive.

export const SORT_OPTIONS = Object.freeze([
    { id: 'modified', label: 'Last modified' },
    { id: 'name', label: 'Name' },
    { id: 'size', label: 'Size' },
]);

const SORT_IDS = SORT_OPTIONS.map((option) => option.id);
export const DEFAULT_SORT = 'modified';

/** Coerce an arbitrary value to a sort id the reducer understands. */
export function normalizeSort(value) {
    return SORT_IDS.includes(value) ? value : DEFAULT_SORT;
}

/**
 * Render a labeled sort selector. Changing it calls `onChange` with a
 * normalized sort id suitable for `sortStashItems`.
 *
 * @param {{sort?: string, onChange?: (sort: string) => void, label?: string}} [options]
 * @returns {HTMLElement}
 */
export function renderSortControls({ sort = DEFAULT_SORT, onChange, label = 'Sort by' } = {}) {
    const current = normalizeSort(sort);
    const wrap = document.createElement('div');
    wrap.className = 'plexisuite-sort-controls';

    const id = `plexisuite-sort-${Math.random().toString(36).slice(2, 9)}`;
    const labelEl = document.createElement('label');
    labelEl.className = 'plexisuite-sort-label';
    labelEl.htmlFor = id;
    labelEl.textContent = label;
    wrap.appendChild(labelEl);

    const select = document.createElement('select');
    select.id = id;
    select.className = 'plexisuite-sort-select';
    select.dataset.sortSelect = '';
    select.setAttribute('aria-label', label);
    for (const option of SORT_OPTIONS) {
        const el = document.createElement('option');
        el.value = option.id;
        el.textContent = option.label;
        el.selected = option.id === current;
        select.appendChild(el);
    }
    select.value = current;
    select.addEventListener('change', () => onChange?.(normalizeSort(select.value)));
    wrap.appendChild(select);
    return wrap;
}
