/**
 * Command palette with fuzzy filtering, arrow-key navigation, Enter/Escape and
 * grouped results. Built on the accessible dialog service for focus trapping.
 *
 * The result list follows the combobox/listbox pattern: focus stays in the
 * search box, `aria-activedescendant` points at the active option, and each
 * option carries `aria-selected`.
 */

import { createDialog } from './dialog.js';
import { createCommandPaletteDebouncer } from './command-palette-debounce.js';
import { toAriaKeyShortcuts } from './shortcut-aria.js';

/**
 * Score a fuzzy subsequence match. Higher is better; -1 means no match.
 * Consecutive hits and word-boundary hits score extra, so "sv" ranks
 * "Save View" above "settings viewer".
 *
 * @param {string} query
 * @param {string} text
 * @returns {number}
 */
export function fuzzyMatch(query, text) {
    const needle = String(query ?? '').trim().toLowerCase();
    if (!needle) return 0;
    const haystack = String(text ?? '').toLowerCase();
    let score = 0;
    let needleIndex = 0;
    let streak = 0;

    for (let i = 0; i < haystack.length && needleIndex < needle.length; i += 1) {
        if (haystack[i] === needle[needleIndex]) {
            needleIndex += 1;
            streak += 1;
            score += 1 + streak * 4;
            const previous = haystack[i - 1];
            if (i === 0 || previous === ' ' || previous === '-' || previous === '_' || previous === '/') {
                score += 3;
            }
        } else {
            streak = 0;
        }
    }
    return needleIndex === needle.length ? score : -1;
}

/**
 * @param {object} [options]
 * @param {Array<object>} [options.commands=[]] - { id, label, group, keywords, shortcut, onSelect, disabled }.
 * @param {string} [options.title='Command palette']
 * @param {string} [options.placeholder='Type a command…']
 * @param {number} [options.maxResults=50]
 * @returns {object} Handle with open/close/destroy/element and a `result` promise.
 */
export function createCommandPalette(options = {}) {
    const {
        commands = [],
        title = 'Command palette',
        placeholder = 'Type a command…',
        maxResults = 50,
    } = options;

    const listId = `pcx-command-list-${Math.random().toString(36).slice(2)}`;
    let optionCounter = 0;

    const search = document.createElement('input');
    search.type = 'text';
    search.className = 'pcx-command-search';
    search.placeholder = placeholder;
    search.setAttribute('role', 'combobox');
    search.setAttribute('aria-autocomplete', 'list');
    search.setAttribute('aria-expanded', 'false');
    search.setAttribute('aria-controls', listId);
    search.setAttribute('aria-label', 'Search commands');

    const list = document.createElement('div');
    list.id = listId;
    list.className = 'pcx-command-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Commands');

    // The empty state announces a no-match query, but a filtered list with
    // results was silent about how many commands remained. Keep ONE polite
    // live region for the result count (created here, not per render) so a
    // screen reader learns when a typed query narrows or widens the list.
    const count = document.createElement('div');
    count.className = 'pcx-command-count pcx-sr-only';
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    count.setAttribute('aria-atomic', 'true');

    const content = document.createElement('div');
    content.className = 'pcx-command-palette-content';
    content.append(search, list, count);

    let visible = [];
    let activeIndex = 0;
    // Grouped rendering can put options in a different DOM order than the
    // ranked `visible` list. Keep an index-aligned array so aria-selected and
    // aria-activedescendant always describe the command Enter will run.
    let optionElements = [];

    // Free-text typing is coalesced; opening the palette and keyboard
    // navigation remain synchronous via setQuery().
    const filterDebouncer = createCommandPaletteDebouncer((value) => setQuery(value));

    const dialog = createDialog({
        title,
        content,
        className: 'pcx-command-palette',
        // The palette dismisses itself on Escape, but the dialog is the layer
        // that owns the key: it consumes Escape first so an open modal below
        // cannot be dismissed on the same press, then hands it here.
        closeOnEscape: false,
        onEscape: () => dialog.close(null),
        showCloseButton: false,
        initialFocus: search,
        onClose: () => {
            filterDebouncer.cancel();
            search.removeEventListener('keydown', onKeydown);
            search.setAttribute('aria-expanded', 'false');
            // The popup is gone: leave no active descendant pointing into it.
            search.removeAttribute('aria-activedescendant');
        },
    });

    function filter(query) {
        const scored = [];
        commands.forEach((command) => {
            const haystack = `${command.label || ''} ${(command.keywords || []).join(' ')}`;
            const score = fuzzyMatch(query, haystack);
            const labelScore = fuzzyMatch(query, command.label || '');
            if (score >= 0) scored.push({ command, score: Math.max(score, labelScore) });
        });
        scored.sort((a, b) => b.score - a.score);
        const capped = scored.slice(0, Math.max(1, Number(maxResults) || 50)).map((entry) => entry.command);
// The mounted options can be a subset; keep the full match count as
// non-enumerable metadata so callers still see a plain array.
Object.defineProperty(capped, 'totalMatches', { value: scored.length, enumerable: false });
return capped;
    }

    function isSelectable(command) {
        return command && !command.disabled;
    }

    function moveActive(delta) {
        if (visible.length === 0) return;
        let index = activeIndex;
        for (let step = 0; step < visible.length; step += 1) {
            index = (index + delta + visible.length) % visible.length;
            if (isSelectable(visible[index])) { activeIndex = index; break; }
        }
        renderActiveState();
    }

    function renderActiveState() {
        optionElements.forEach((option, index) => {
            const selected = index === activeIndex;
            option.setAttribute('aria-selected', selected ? 'true' : 'false');
            option.classList.toggle('is-active', selected);
        });
        const activeOption = optionElements[activeIndex];
        if (activeOption) {
            search.setAttribute('aria-activedescendant', activeOption.id);
            activeOption.scrollIntoView?.({ block: 'nearest' });
        } else {
            search.removeAttribute('aria-activedescendant');
        }
    }

    function render(optionsList) {
        visible = optionsList;
var totalMatches = Number(visible.totalMatches) || visible.length;
activeIndex = visible.findIndex(isSelectable);
        if (activeIndex < 0) activeIndex = 0;

        // Mirror the visible result count into the persistent live region.
        // Zero results are covered by the empty-state status below, so leave
        // the count quiet there to avoid two announcements for one query.
        // Only write on change so re-rendering an unchanged query cannot make
        // assistive tech re-announce the same count.
        const countText = visible.length
            ? `${visible.length} command${visible.length === 1 ? '' : 's'}`
            : '';
        if (count.textContent !== countText) count.textContent = countText;

        list.textContent = '';
        optionElements = [];

        // An unmatched query used to clear the listbox and render nothing at
        // all, leaving the palette blank with no explanation. Show a localizable
        // empty-state message so "no matches" is distinguishable from "still
        // loading / broken". It is built from this render's own result slice
        // and appended after the clear above, so a later query (or a different
        // command set after an account switch) can never leave a stale message.
        if (visible.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.setAttribute('role', 'status');
            empty.setAttribute('aria-live', 'polite');
            empty.setAttribute('aria-atomic', 'true');
            empty.textContent = 'No matching commands. Try a different search.';
            list.appendChild(empty);
            renderActiveState();
            return;
        }

        const groups = new Map();
        visible.forEach((command) => {
            const group = command.group || 'Commands';
            if (!groups.has(group)) groups.set(group, []);
            groups.get(group).push(command);
        });

        for (const [groupName, items] of groups) {
            const heading = document.createElement('div');
            heading.className = 'pcx-command-group-label';
            heading.setAttribute('role', 'presentation');
            heading.textContent = groupName;
            list.appendChild(heading);

            for (const command of items) {
                const option = document.createElement('div');
                option.id = `pcx-command-option-${++optionCounter}`;
                option.className = 'pcx-command-option';
                option.setAttribute('role', 'option');
option.setAttribute('aria-setsize', String(totalMatches));
option.setAttribute('aria-posinset', String(visible.indexOf(command) + 1));
option.setAttribute('aria-selected', 'false');
                if (command.disabled) option.setAttribute('aria-disabled', 'true');

                const label = document.createElement('span');
                label.className = 'pcx-command-label';
                label.textContent = command.label || '';
                option.appendChild(label);

                if (command.shortcut) {
                    const shortcut = document.createElement('span');
                    shortcut.className = 'pcx-command-shortcut';
                    shortcut.setAttribute('aria-hidden', 'true');
                    shortcut.textContent = command.shortcut;
                    option.appendChild(shortcut);
                    // The visible glyph is aria-hidden, so the option itself
                    // must expose the shortcut semantically to assistive tech.
                    const ariaKeys = toAriaKeyShortcuts(command.shortcut);
                    if (ariaKeys) option.setAttribute('aria-keyshortcuts', ariaKeys);
                }

                if (!command.disabled) {
                    option.addEventListener('click', () => select(command));
                    option.addEventListener('mousemove', () => {
                        const index = visible.indexOf(command);
                        if (index >= 0 && index !== activeIndex) {
                            activeIndex = index;
                            renderActiveState();
                        }
                    });
                }
                list.appendChild(option);
                optionElements[visible.indexOf(command)] = option;
            }
        }
        renderActiveState();
    }

    function select(command) {
        if (!isSelectable(command)) return;
        if (typeof command.onSelect === 'function') command.onSelect(command);
        dialog.close(command);
    }

    // Keys that act on the rendered result list. Free-text filtering is
    // debounced, so a pending query must be applied before any of these run:
    // otherwise ArrowDown moves over (and Enter can execute) a command from
    // the stale list that no longer matches what the user typed.
    const RESULT_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter']);

    function onKeydown(event) {
        if (filterDebouncer.pending && RESULT_KEYS.has(event.key)) {
            filterDebouncer.cancel();
            setQuery(search.value);
        }
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                moveActive(1);
                break;
            case 'ArrowUp':
                event.preventDefault();
                moveActive(-1);
                break;
            case 'Home':
                event.preventDefault();
                activeIndex = visible.findIndex(isSelectable);
                if (activeIndex < 0) activeIndex = 0;
                renderActiveState();
                break;
            case 'End':
                event.preventDefault();
                activeIndex = visible.length - 1;
                // Mirror Home: skip trailing disabled commands so the active
                // descendant never lands on an option Enter refuses to run.
                while (activeIndex > 0 && !isSelectable(visible[activeIndex])) activeIndex -= 1;
                renderActiveState();
                break;
            case 'Enter': {
                event.preventDefault();
                const command = visible[activeIndex];
                if (isSelectable(command)) select(command);
                break;
            }
            default:
                break;
        }
    }

    // Tab dismisses the palette. Registered on the document in the capture
    // phase at creation time so it runs before the dialog's own Tab focus
    // trap; closing the dialog also removes that trap, letting the browser
    // perform its normal Tab focus move.
    function onDocumentTab(event) {
        if (event.key === 'Tab' && dialog.isOpen) dialog.close(null);
    }

    function setQuery(query) {
        search.value = query;
        render(filter(query));
    }

    search.addEventListener('input', () => filterDebouncer.schedule(search.value));
    search.addEventListener('keydown', onKeydown);
    document.addEventListener('keydown', onDocumentTab, true);

    const result = dialog.closed.then((value) => (value === undefined ? null : value));

    const handle = {
        element: dialog.element,
        search,
        list,
        result,
        dialog,
        open() {
            setQuery('');
            search.setAttribute('aria-expanded', 'true');
            dialog.open();
            search.focus();
            return handle;
        },
        close(value = null) { dialog.close(value); },
        setQuery,
        destroy() {
            document.removeEventListener('keydown', onDocumentTab, true);
            dialog.close(null);
        },
    };
    return handle;
}
