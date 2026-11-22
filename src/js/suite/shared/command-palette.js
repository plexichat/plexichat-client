/**
 * Global PlexiSuite command palette.
 *
 * A small, dependency-light overlay driven entirely by the shared action
 * registry. The shell only has to provide a root element; matching, keyboard
 * navigation and activation live here so they can be unit-tested without the
 * rest of the suite boot sequence.
 */

import { listSuiteActions } from './actions.js';

/** Human-readable shortcut shown in the cheatsheet and the palette footer. */
export const SUITE_PALETTE_SHORTCUT = 'Ctrl/Cmd+K';

/**
 * Case-insensitive match over the searchable text of an action.
 *
 * @param {object[]} commands
 * @param {string} query
 * @returns {object[]} a new array; original order is preserved
 */
export function filterPaletteCommands(commands, query) {
    const list = Array.isArray(commands) ? commands : [];
    const needle = String(query || '').trim().toLowerCase();
    if (!needle) return list.slice();
    return list.filter((command) => {
        const haystack = [
            command?.label,
            command?.group,
            command?.hint,
            ...(Array.isArray(command?.keywords) ? command.keywords : []),
        ].filter(Boolean).join(' ').toLowerCase();
        return haystack.includes(needle);
    });
}

/**
 * True for the global Ctrl+K / Cmd+K chord (without extra modifiers).
 *
 * @param {KeyboardEvent} event
 */
export function isPaletteShortcut(event) {
    if (!event || event.altKey || event.shiftKey) return false;
    if (!(event.ctrlKey || event.metaKey)) return false;
    return String(event.key || '').toLowerCase() === 'k';
}

/**
 * Build the palette inside `root` and return its controls.
 *
 * @param {{root: HTMLElement, commands?: Function, onRun?: Function,
 *   doc?: Document}} options
 */
export function createCommandPalette({
    root,
    commands = listSuiteActions,
    onRun = () => {},
    doc = typeof document !== 'undefined' ? document : null,
} = {}) {
    const empty = {
        open() {}, close() {}, toggle() {}, refresh() {}, destroy() {},
        isOpen: () => false,
    };
    if (!root || !doc) return empty;

    let isOpen = false;
    let matches = [];
    let activeIndex = 0;
    let previousFocus = null;

    root.classList.add('suite-command-palette');
    root.classList.add('hidden');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Command palette');
    root.setAttribute('aria-modal', 'true');

    const inputWrap = doc.createElement('div');
    inputWrap.className = 'suite-palette-input-wrap';
    const icon = doc.createElement('i');
    icon.className = 'ph ph-magnifying-glass';
    icon.setAttribute('aria-hidden', 'true');
    const input = doc.createElement('input');
    input.type = 'search';
    input.className = 'suite-palette-input';
    input.placeholder = 'Type a command or app name';
    input.setAttribute('aria-label', 'Search commands');
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-autocomplete', 'list');
    const esc = doc.createElement('kbd');
    esc.className = 'suite-palette-esc';
    esc.textContent = 'Esc';
    inputWrap.append(icon, input, esc);

    const list = doc.createElement('div');
    list.className = 'suite-palette-list';
    list.id = 'suite-palette-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Available commands');

    const footer = doc.createElement('div');
    footer.className = 'suite-palette-footer';
    const count = doc.createElement('span');
    count.className = 'suite-palette-count';
    const help = doc.createElement('span');
    help.textContent = '↑↓ navigate · Enter run';
    footer.append(count, help);

    root.append(inputWrap, list, footer);
    input.setAttribute('aria-controls', list.id);

    const optionId = (index) => `suite-palette-opt-${index}`;

    const syncActive = () => {
        const options = [...list.querySelectorAll('.suite-palette-item')];
        options.forEach((option, index) => {
            const selected = index === activeIndex;
            option.classList.toggle('active', selected);
            option.setAttribute('aria-selected', selected ? 'true' : 'false');
            option.tabIndex = selected ? 0 : -1;
            if (selected) {
                input.setAttribute('aria-activedescendant', option.id);
                if (typeof option.scrollIntoView === 'function') {
                    option.scrollIntoView({ block: 'nearest' });
                }
            }
        });
        if (!options.length) input.removeAttribute('aria-activedescendant');
    };

    const render = (query = '') => {
        const available = typeof commands === 'function' ? commands() : commands;
        matches = filterPaletteCommands(Array.isArray(available) ? available : [], query);
        if (activeIndex >= matches.length) activeIndex = 0;
        list.textContent = '';
        matches.forEach((command, index) => {
            const option = doc.createElement('button');
            option.type = 'button';
            option.id = optionId(index);
            option.className = 'suite-palette-item';
            option.setAttribute('role', 'option');
            option.dataset.actionId = command.id;

            const label = doc.createElement('span');
            label.className = 'suite-palette-item-label';
            label.textContent = command.label;
            option.appendChild(label);

            if (command.group) {
                const group = doc.createElement('span');
                group.className = 'suite-palette-item-group';
                group.textContent = command.group;
                option.appendChild(group);
            }
            if (command.hint) {
                const hint = doc.createElement('kbd');
                hint.className = 'suite-palette-item-hint';
                hint.textContent = command.hint;
                option.appendChild(hint);
            }

            option.addEventListener('click', () => {
                close(true);
                onRun(command);
            });
            list.appendChild(option);
        });
        count.textContent = matches.length
            ? `${matches.length} command${matches.length === 1 ? '' : 's'}`
            : 'No matching commands';
        syncActive();
    };

    const move = (delta) => {
        if (!matches.length) return;
        activeIndex = (activeIndex + delta + matches.length) % matches.length;
        syncActive();
    };

    const close = (restoreFocus = false) => {
        if (!isOpen) return;
        isOpen = false;
        root.classList.add('hidden');
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        if (restoreFocus && previousFocus && typeof previousFocus.focus === 'function') {
            previousFocus.focus();
        }
        previousFocus = null;
    };

    const open = () => {
        if (isOpen) {
            input.value = '';
            render('');
            input.focus();
            return;
        }
        isOpen = true;
        previousFocus = doc.activeElement || null;
        root.classList.remove('hidden');
        input.value = '';
        input.setAttribute('aria-expanded', 'true');
        activeIndex = 0;
        render('');
        input.focus();
    };

    const runActive = () => {
        const command = matches[activeIndex];
        if (!command) return;
        close(true);
        onRun(command);
    };

    input.addEventListener('input', () => {
        activeIndex = 0;
        render(input.value);
    });

    input.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            move(1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            move(-1);
        } else if (event.key === 'Home') {
            event.preventDefault();
            activeIndex = 0;
            syncActive();
        } else if (event.key === 'End') {
            event.preventDefault();
            activeIndex = Math.max(0, matches.length - 1);
            syncActive();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            runActive();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            close(true);
        }
    });

    root.addEventListener('mousedown', (event) => {
        // Keep focus in the combobox when clicking non-option chrome.
        if (!event.target.closest('.suite-palette-item')) event.preventDefault();
    });

    const onDocumentClick = (event) => {
        if (isOpen && !root.contains(event.target)) close();
    };
    doc.addEventListener('click', onDocumentClick);

    return {
        open,
        close,
        isOpen: () => isOpen,
        toggle: () => (isOpen ? close(true) : open()),
        refresh: () => render(input.value),
        destroy() {
            close();
            doc.removeEventListener('click', onDocumentClick);
            root.textContent = '';
        },
    };
}
