// Saved filter presets and combined predicates for launcher item lists.
//
// The matching rules themselves live in filter-bar.js (owner/type/date/
// collection/pinned). This module layers named, persisted snapshots on top and
// a small predicate composer so several independent predicates can be applied
// with AND semantics. Everything except the renderer is DOM-free: persistence
// is injected, so the store works in node tests without touching localStorage.

import { normalizeFilters, matchesFilters } from './filter-bar.js';

export const PRESET_LIMIT = 12;
export const DEFAULT_APP = 'plexistash';

function slug(value) {
    return String(value || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
}

/** Coerce arbitrary input into a bounded, renderable preset. */
export function normalizePreset(input = {}) {
    const source = input && typeof input === 'object' ? input : {};
    const name = String(source.name || '').trim().slice(0, 60) || 'Untitled filter';
    const id = String(source.id || slug(name) || 'preset');
    const createdAt = Number(source.createdAt) || 0;
    return { id, name, filters: normalizeFilters(source.filters), createdAt };
}

function readList(read, appId) {
    try {
        const raw = read?.(appId);
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!Array.isArray(parsed)) return [];
        return parsed.slice(0, PRESET_LIMIT).map(normalizePreset);
    } catch {
        return [];
    }
}

/**
 * Create a preset store backed by injected read/write functions.
 *
 * `read(appId)` returns either a JSON string or an array; `write(appId, json)`
 * persists the serialized list. Both are best-effort — a throwing backend
 * degrades to an in-memory empty list rather than breaking rendering.
 *
 * @param {{read?: Function, write?: Function, appId?: string, limit?: number}} [options]
 */
export function createFilterPresetStore({
    read = () => [],
    write = () => {},
    appId = DEFAULT_APP,
    limit = PRESET_LIMIT,
} = {}) {
    const cap = Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : PRESET_LIMIT;
    const persist = (list) => {
        const bounded = list.slice(0, cap);
        try {
            write(appId, JSON.stringify(bounded));
        } catch {
            // Persistence is best-effort; the returned list still reflects the
            // requested change for the current render.
        }
        return bounded;
    };
    return {
        appId,
        list: () => readList(read, appId).slice(0, cap),
        get(id) {
            return readList(read, appId).find((preset) => preset.id === String(id)) || null;
        },
        save(name, filters) {
            const preset = normalizePreset({ name, filters, createdAt: Date.now() });
            const list = readList(read, appId);
            const index = list.findIndex((entry) => (
                entry.id === preset.id || entry.name.toLowerCase() === preset.name.toLowerCase()
            ));
            if (index >= 0) {
                list[index] = { ...preset, createdAt: list[index].createdAt || preset.createdAt };
            } else {
                list.push(preset);
            }
            return persist(list);
        },
        remove(id) {
            return persist(readList(read, appId).filter((preset) => preset.id !== String(id)));
        },
    };
}

/** Build a single predicate from a filter state (delegates to matchesFilters). */
export function predicateForFilters(filters = {}, now = Date.now()) {
    return (item) => matchesFilters(item, filters, now);
}

/** Combine predicates with AND semantics; non-functions are ignored. */
export function combinePredicates(predicates = []) {
    const list = Array.isArray(predicates)
        ? predicates.filter((fn) => typeof fn === 'function')
        : [];
    return (item) => list.every((fn) => Boolean(fn(item)));
}

/** Filter a list by the conjunction of the given predicates. */
export function filterItemsByPredicates(items = [], predicates = []) {
    const list = Array.isArray(items) ? items : [];
    const matches = combinePredicates(predicates);
    return list.filter((item) => matches(item));
}

/**
 * Render an accessible saved-filter picker: apply, save the current filters,
 * and delete the active preset. Every control reports through a callback.
 *
 * @param {{presets?: Array, activeId?: string, onApply?: Function, onSave?: Function, onDelete?: Function}} [options]
 * @returns {HTMLElement}
 */
export function renderPresetBar({
    presets = [],
    activeId = '',
    onApply,
    onSave,
    onDelete,
} = {}) {
    const root = document.createElement('div');
    root.className = 'plexisuite-filter-presets';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Saved filters');

    const field = document.createElement('label');
    field.className = 'plexisuite-preset-field';
    const title = document.createElement('span');
    title.textContent = 'Saved filter';
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Apply saved filter');
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'No preset applied';
    select.appendChild(none);
    for (const preset of Array.isArray(presets) ? presets : []) {
        const option = document.createElement('option');
        option.value = String(preset.id);
        option.textContent = preset.name;
        if (String(preset.id) === String(activeId)) option.selected = true;
        select.appendChild(option);
    }
    select.value = activeId ? String(activeId) : '';
    select.addEventListener('change', () => onApply?.(select.value));
    field.append(title, select);
    root.appendChild(field);

    const name = document.createElement('input');
    name.type = 'text';
    name.className = 'plexisuite-preset-name';
    name.placeholder = 'New filter name';
    name.setAttribute('aria-label', 'New filter name');
    root.appendChild(name);

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-secondary btn-sm';
    save.textContent = 'Save filter';
    save.addEventListener('click', () => {
        const value = name.value.trim();
        if (!value) return;
        onSave?.(value);
        name.value = '';
    });
    root.appendChild(save);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-secondary btn-sm';
    remove.textContent = 'Delete filter';
    remove.setAttribute('aria-label', 'Delete saved filter');
    remove.disabled = !activeId;
    remove.addEventListener('click', () => onDelete?.(activeId));
    root.appendChild(remove);

    return root;
}
