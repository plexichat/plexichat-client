/**
 * PlexiStash file-manager keyboard model.
 *
 * Drive-style multi-select and keyboard navigation are kept as a pure state
 * machine plus a thin DOM binding. The state machine is unit-testable without
 * a browser; the binding layers roving tabindex, ARIA selection state and
 * callback/event dispatch on top of it.
 *
 * The client is never the authority for an action — selection only chooses
 * which item ids are handed to callbacks that perform permission-checked API
 * calls. Rename/delete intentionally dispatch requests rather than mutating
 * items locally.
 */

import { isEditableTarget } from '../../../app/shortcut-guard.js';

/** Single-key shortcuts (modifier combinations handled separately). */
export const FILE_MANAGER_SHORTCUTS = Object.freeze({
    ArrowDown: 'move-next',
    ArrowRight: 'move-next',
    ArrowUp: 'move-prev',
    ArrowLeft: 'move-prev',
    Home: 'move-first',
    End: 'move-last',
    ' ': 'toggle-select',
    Enter: 'open',
    F2: 'rename',
    Delete: 'delete',
    Backspace: 'delete',
    Escape: 'clear',
});

/**
 * Resolve a keyboard event descriptor to a file-manager action.
 * Shift+arrow extends the selection range, Ctrl/Cmd+A selects everything.
 *
 * @param {{key?: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean}} event
 * @returns {string|null}
 */
export function resolveFileManagerKey(event = {}) {
    const key = String(event.key ?? '');
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        if (key.toLowerCase() === 'a') return 'select-all';
        return null;
    }
    if (event.altKey) return null;
    if (key === 'ArrowDown' || key === 'ArrowRight') {
        return event.shiftKey ? 'range-next' : 'move-next';
    }
    if (key === 'ArrowUp' || key === 'ArrowLeft') {
        return event.shiftKey ? 'range-prev' : 'move-prev';
    }
    if (key in FILE_MANAGER_SHORTCUTS) return FILE_MANAGER_SHORTCUTS[key];
    return null;
}

/**
 * Create a pure single-selection/range-selection model.
 * @param {Array<string|number>} [ids]
 */
export function createSelectionModel(ids = []) {
    let items = [];
    let selected = new Set();
    let anchor = -1;
    let focus = -1;

    function normalize() {
        const valid = new Set(items);
        selected = new Set([...selected].filter((id) => valid.has(id)));
        anchor = anchor >= items.length ? -1 : anchor;
        focus = items.length ? Math.min(Math.max(0, focus), items.length - 1) : -1;
    }

    const model = {
        setItems(nextIds = []) {
            items = (Array.isArray(nextIds) ? nextIds : []).map(String);
            normalize();
            return this;
        },
        get items() { return items.slice(); },
        get focusIndex() { return focus; },
        get anchorIndex() { return anchor; },
        get size() { return selected.size; },
        has(id) { return selected.has(String(id)); },
        selectedIds() { return items.filter((id) => selected.has(id)); },
        clear() {
            selected = new Set();
            anchor = -1;
            return this;
        },
        select(id) {
            if (!items.includes(String(id))) return this;
            selected.add(String(id));
            return this;
        },
        deselect(id) {
            selected.delete(String(id));
            return this;
        },
        toggle(id) {
            const key = String(id);
            if (selected.has(key)) selected.delete(key);
            else if (items.includes(key)) selected.add(key);
            return this;
        },
        selectAll() {
            selected = new Set(items);
            return this;
        },
        setFocus(index) {
            if (!items.length) { focus = -1; return this; }
            focus = Math.min(items.length - 1, Math.max(0, Number(index) || 0));
            return this;
        },
        moveFocus(delta) {
            if (!items.length) return this;
            const next = focus < 0 ? (delta > 0 ? 0 : items.length - 1) : focus + delta;
            return this.setFocus(next);
        },
        setAnchor(index) {
            anchor = index >= 0 && index < items.length ? index : -1;
            return this;
        },
        /** Select the inclusive range between anchor and `toIndex`. */
        selectRange(toIndex, additive = false) {
            if (!items.length) return this;
            const end = Math.min(items.length - 1, Math.max(0, Number(toIndex) || 0));
            const start = anchor < 0 ? end : anchor;
            if (!additive) selected = new Set();
            const lo = Math.min(start, end);
            const hi = Math.max(start, end);
            for (let i = lo; i <= hi; i += 1) selected.add(items[i]);
            focus = end;
            return this;
        },
        snapshot() {
            return {
                items: items.slice(),
                selected: this.selectedIds(),
                focusIndex: focus,
                anchorIndex: anchor,
            };
        },
    };
    return model.setItems(ids);
}

/** Event names dispatched by the DOM binding. */
export const FILE_MANAGER_EVENTS = Object.freeze({
    open: 'plexistash:open-item',
    rename: 'plexistash:rename-request',
    delete: 'plexistash:delete-request',
    selectionChange: 'plexistash:selection-change',
});

function dispatch(container, name, detail) {
    const Ctor = (typeof CustomEvent !== 'undefined')
        ? CustomEvent
        : (container.ownerDocument?.defaultView?.CustomEvent || window.CustomEvent);
    container.dispatchEvent(new Ctor(name, { detail, bubbles: true, cancelable: true }));
}

/**
 * True for nested fields that own their keys: text-entry inputs, textareas,
 * selects and contenteditable regions. Checkbox/radio inputs are excluded
 * because the file-manager model already mirrors their selection state and
 * handles Space itself.
 */
function ownsTextEntryKeys(target) {
    if (!isEditableTarget(target)) return false;
    const tag = String(target?.tagName || '').toUpperCase();
    if (tag !== 'INPUT') return true;
    const type = String(target.type || 'text').toLowerCase();
    return type !== 'checkbox' && type !== 'radio';
}

/**
 * Bind keyboard navigation/selection to a file list container.
 *
 * Cards are discovered at event time via `itemSelector`, so items mounted
 * after the dashboard renders are handled without re-binding.
 *
 * @param {HTMLElement} container
 * @param {{itemSelector?: string, checkboxSelector?: string,
 *   onOpen?: Function, onRename?: Function, onDelete?: Function,
 *   onSelectionChange?: Function}} [options]
 * @returns {{model: object, refresh: Function, destroy: Function, focusItem: Function}}
 */
export function bindFileManagerKeyboard(container, options = {}) {
    if (!container) {
        const empty = createSelectionModel();
        return { model: empty, refresh: () => {}, destroy: () => {}, focusItem: () => {} };
    }
    const {
        itemSelector = '.plexisuite-domain-card[data-item-id]',
        checkboxSelector = '[data-stash-select]',
        onOpen,
        onRename,
        onDelete,
        onSelectionChange,
    } = options;

    const model = createSelectionModel();
    container.setAttribute('role', 'listbox');
    container.setAttribute('aria-multiselectable', 'true');

    function cards() {
        return Array.from(container.querySelectorAll(itemSelector) || []);
    }
    function idsOf(nodes) {
        return nodes.map((card) => String(card.dataset.itemId || ''));
    }
    function refresh() {
        const list = cards();
        model.setItems(idsOf(list));
        list.forEach((card, index) => {
            const id = String(card.dataset.itemId || '');
            const isSelected = model.has(id);
            card.classList.toggle('is-selected', isSelected);
            card.setAttribute('aria-selected', String(isSelected));
            const checkbox = card.querySelector(checkboxSelector);
            if (checkbox) checkbox.checked = isSelected;
            card.tabIndex = index === model.focusIndex ? 0 : -1;
        });
        emitSelection();
        return model;
    }
    function emitSelection() {
        const ids = model.selectedIds();
        onSelectionChange?.(ids);
        dispatch(container, FILE_MANAGER_EVENTS.selectionChange, { ids });
    }
    function focusItem(index) {
        const list = cards();
        if (!list.length) return;
        model.setFocus(index);
        list.forEach((card, i) => { card.tabIndex = i === model.focusIndex ? 0 : -1; });
        list[model.focusIndex].focus?.();
    }
    function selectedPayload() {
        return { ids: model.selectedIds(), focusId: model.items[model.focusIndex] || null };
    }
    function notify(name, cb, detail) {
        cb?.(detail);
        dispatch(container, name, detail);
    }

    function onKeydown(event) {
        // The launcher mounts the filter bar inside this listbox and each card
        // contains its action menu, so not every keydown here belongs to the
        // file-manager model. A text field keeps its typing/selection/
        // navigation keys, and a nested control that already consumed the key
        // (the menu preventDefaults arrows/Home/End/Enter) must not also move
        // card focus, toggle selection or dispatch open/delete requests.
        if (event.defaultPrevented || ownsTextEntryKeys(event.target)) return;
        const action = resolveFileManagerKey(event);
        if (!action) return;
        const list = cards();
        const focused = list.findIndex((card) => card === document.activeElement
            || card.contains(document.activeElement));
        if (focused >= 0) model.setFocus(focused);
        if (!model.items.length && action !== 'select-all' && action !== 'clear') return;

        switch (action) {
            case 'move-next':
            case 'move-prev': {
                event.preventDefault();
                if (focused < 0) model.setFocus(0);
                else model.moveFocus(action === 'move-next' ? 1 : -1);
                if (action === 'move-next') model.setAnchor(model.focusIndex);
                refresh();
                focusItem(model.focusIndex);
                break;
            }
            case 'range-next':
            case 'range-prev': {
                event.preventDefault();
                if (focused < 0) model.setFocus(0);
                if (model.anchorIndex < 0) model.setAnchor(model.focusIndex);
                const target = model.focusIndex + (action === 'range-next' ? 1 : -1);
                model.selectRange(target, true);
                refresh();
                focusItem(model.focusIndex);
                break;
            }
            case 'move-first':
            case 'move-last': {
                event.preventDefault();
                model.setFocus(action === 'move-first' ? 0 : model.items.length - 1);
                model.setAnchor(model.focusIndex);
                refresh();
                focusItem(model.focusIndex);
                break;
            }
            case 'toggle-select': {
                event.preventDefault();
                const id = model.items[model.focusIndex];
                if (id) {
                    model.toggle(id);
                    model.setAnchor(model.focusIndex);
                }
                refresh();
                break;
            }
            case 'select-all': {
                event.preventDefault();
                model.selectAll();
                refresh();
                break;
            }
            case 'clear': {
                model.clear();
                refresh();
                break;
            }
            case 'open': {
                const id = model.items[model.focusIndex];
                if (id) {
                    event.preventDefault();
                    notify(FILE_MANAGER_EVENTS.open, onOpen, { ...selectedPayload(), id });
                }
                break;
            }
            case 'rename': {
                const ids = model.size ? model.selectedIds() : [model.items[model.focusIndex]].filter(Boolean);
                if (ids.length) {
                    event.preventDefault();
                    notify(FILE_MANAGER_EVENTS.rename, onRename, { ids });
                }
                break;
            }
            case 'delete': {
                const ids = model.size ? model.selectedIds() : [model.items[model.focusIndex]].filter(Boolean);
                if (ids.length) {
                    event.preventDefault();
                    notify(FILE_MANAGER_EVENTS.delete, onDelete, { ids });
                }
                break;
            }
            default:
                break;
        }
    }

    function onFocusIn(event) {
        const card = event.target?.closest?.(itemSelector);
        if (!card || !container.contains(card)) return;
        const list = cards();
        const index = list.indexOf(card);
        if (index >= 0 && index !== model.focusIndex) {
            model.setFocus(index);
            list.forEach((node, i) => { node.tabIndex = i === index ? 0 : -1; });
        }
    }

    container.addEventListener('keydown', onKeydown);
    container.addEventListener('focusin', onFocusIn);
    refresh();

    return {
        model,
        refresh,
        focusItem,
        destroy() {
            container.removeEventListener('keydown', onKeydown);
            container.removeEventListener('focusin', onFocusIn);
        },
    };
}
