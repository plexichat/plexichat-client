/**
 * Global PlexiSuite command palette.
 *
 * A small, dependency-light overlay driven entirely by the shared action
 * registry. The shell only has to provide a root element; matching, keyboard
 * navigation and activation live here so they can be unit-tested without the
 * rest of the suite boot sequence.
 *
 * Every keystroke used to rebuild the lowercased haystack for every command.
 * A haystack depends only on the command's text, never on the query, so it is
 * now memoized per command in a bounded LRU cache (the same pattern used by
 * `suite/shared/search.js` for item haystacks). Cache keys are the command
 * objects themselves - a cheap pointer lookup - and each entry carries the
 * exact field values it was built from, so an in-place edit of a command can
 * never be answered with a stale haystack. The fixed entry cap keeps a long
 * registry from growing memory without bound.
 */

import { listSuiteActions } from './actions.js';
import { createOverlayLayer } from './overlay-stack.js';
import { isEditableTarget } from '../../app/shortcut-guard.js';
import { inertDialogSiblings } from '../../ui/dialog-inert.js';
import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../../ui/history-dismiss.js';

/** Shared history-dismiss registry key for this palette instance. */
const HISTORY_DISMISS_KEY = 'suite-command-palette';

/** Human-readable shortcut shown in the cheatsheet and the palette footer. */
export const SUITE_PALETTE_SHORTCUT = 'Ctrl/Cmd+K';

/** Hard cap on cached per-command haystacks. */
export const PALETTE_HAYSTACK_CACHE_CAP = 256;

/** Bounded LRU: command object -> { parts, lower }. */
export const paletteHaystackCache = new Map();

/** Diagnostics: how many haystacks were actually built (cache misses). */
export const paletteHaystackComputes = { count: 0 };

/** True when two arrays of values are element-for-element identical. */
function sameParts(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        // Object.is also treats NaN as equal to itself (stringified as "NaN").
        if (!Object.is(a[i], b[i])) return false;
    }
    return true;
}

/**
 * Return the lowercased search haystack for `command`, building it only when
 * the command's searchable text actually changed. The source fields are read
 * and compared on every hit, but the array filter, join and lowercase are
 * skipped; the emitted string is byte-for-byte identical to the old inline
 * derivation.
 *
 * @param {object} command
 * @returns {string}
 */
export function paletteHaystackFor(command) {
    const keywords = Array.isArray(command?.keywords) ? command.keywords : [];
    const parts = [command?.label, command?.group, command?.hint, ...keywords];
    const cached = paletteHaystackCache.get(command);
    if (cached && sameParts(cached.parts, parts)) {
        // Refresh recency without changing the (immutable) cached value.
        paletteHaystackCache.delete(command);
        paletteHaystackCache.set(command, cached);
        return cached.lower;
    }
    const lower = parts.filter(Boolean).join(' ').toLowerCase();
    if (paletteHaystackCache.size >= PALETTE_HAYSTACK_CACHE_CAP) {
        const oldest = paletteHaystackCache.keys().next().value;
        if (oldest !== undefined) paletteHaystackCache.delete(oldest);
    }
    paletteHaystackComputes.count += 1;
    paletteHaystackCache.set(command, { parts: parts.slice(), lower });
    return lower;
}

/** Test/maintenance helper: drop every cached haystack and reset diagnostics. */
export function clearPaletteHaystackCache() {
    paletteHaystackCache.clear();
    paletteHaystackComputes.count = 0;
}

/** Focusable controls, mirroring ui/dialog.js. */
const FOCUS_RETURN_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** True only when a node is still a real, visible programmatic focus target. */
function isFocusReturnTarget(node, doc) {
    if (!node || typeof node.focus !== 'function') return false;
    if (node.isConnected === false) return false;
    if (!doc) return true;
    if (node === doc.body || node === doc.documentElement) return false;
    // A document-like object may not model `isConnected` (e.g. plain stubs).
    // In that case `contains()` is advisory: a node whose connectivity isn't
    // modeled can still be a live focus target, and the explicit disabled /
    // inert / hidden checks below decide. Real DOM nodes expose isConnected,
    // so containment stays authoritative there.
    if (typeof doc.contains === 'function'
        && typeof node.isConnected === 'boolean'
        && !doc.contains(node)) return false;
    if (typeof node.disabled === 'boolean' && node.disabled) return false;
    if (typeof node.hasAttribute === 'function' && node.hasAttribute('inert')) return false;
    if (typeof node.closest === 'function' && node.closest('[inert]')) return false;
    if (typeof node.getAttribute === 'function' && node.getAttribute('aria-hidden') === 'true') return false;
    if (typeof node.closest === 'function' && node.closest('[aria-hidden="true"]')) return false;
    if (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) return false;
    if (typeof node.closest === 'function' && node.closest('[hidden]')) return false;
    if (node.style && node.style.display === 'none') return false;
    return true;
}

/** First still-connected visible body control outside the closing palette. */
function firstVisibleBodyControl(doc, exclude) {
    if (!doc || !doc.body || typeof doc.body.querySelectorAll !== 'function') return null;
    const nodes = Array.from(doc.body.querySelectorAll(FOCUS_RETURN_SELECTOR));
    return nodes.find((node) => {
        if (exclude && typeof exclude.contains === 'function' && exclude.contains(node)) return false;
        return isFocusReturnTarget(node, doc);
    }) || null;
}

/**
 * Resolve where focus should land when the palette is dismissed. A re-render
 * can detach or hide the opener while the palette is open; handing focus to
 * that stale node strands keyboard users on <body>. In that case fall back to
 * the first still-connected visible control in the document body, excluding
 * the palette itself. Mirrors ui/dialog.js and captureFocusReturn().
 *
 * @param {HTMLElement|null} opener
 * @param {Document|null} doc
 * @param {HTMLElement|null} [container] palette root, excluded from fallback
 * @returns {HTMLElement|null}
 */
export function resolvePaletteFocusTarget(opener, doc, container = null) {
    if (isFocusReturnTarget(opener, doc)) return opener;
    return firstVisibleBodyControl(doc, container);
}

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
    return list.filter((command) => paletteHaystackFor(command).includes(needle));
}

/**
 * True for the global Ctrl+K / Cmd+K chord (without extra modifiers).
 *
 * A document-level chord must not fire while the user is typing in the
 * composer, a search field or a contenteditable editor: the shell's palette
 * listener toggles the palette for this chord, which moves focus and discards
 * in-progress text. Reuse the shared editable-target guard so every caller of
 * this predicate (including the global shell listener) skips those events.
 *
 * @param {KeyboardEvent} event
 */
export function isPaletteShortcut(event) {
    if (!event || event.altKey || event.shiftKey) return false;
    if (isEditableTarget(event.target)) return false;
    if (!(event.ctrlKey || event.metaKey)) return false;
    return String(event.key || '').toLowerCase() === 'k';
}

/**
 * Build the palette inside `root` and return its controls.
 *
 * @param {{root: HTMLElement, commands?: Function, onRun?: Function,
 *   onShowShortcuts?: Function, doc?: Document}} options
 */
export function createCommandPalette({
    root,
    commands = listSuiteActions,
    onRun = () => {},
    onShowShortcuts = () => {},
    doc = typeof document !== 'undefined' ? document : null,
} = {}) {
    const empty = {
        open() {}, close() {}, toggle() {}, refresh() {}, destroy() {},
        isOpen: () => false,
    };
    if (!root || !doc) return empty;

    // The palette is one layer in the shared suite overlay stack: Escape is
    // only its own while no cheatsheet (or other surface) is stacked above.
    const layer = createOverlayLayer('suite-command-palette');

    let isOpen = false;
    let matches = [];
    let activeIndex = 0;
    let previousFocus = null;
    // Shared background-inert release handle. Reset to a no-op on every close
    // so repeated dismissals restore the page exactly once.
    let restoreInert = () => {};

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
    // The count is a dynamic status message (N commands / No matching
    // commands). Expose it as a polite live region so a screen reader
    // learns when a query matched nothing.
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    count.setAttribute('aria-atomic', 'true');
    // The footer keyboard hints describe shortcut/action pairs. Painting them
    // as one "↑↓ navigate · Enter run" text run left assistive tech with a
    // bare string instead of paired keys and actions. Render a named
    // description list so each key is explicitly tied to what it does.
    const help = doc.createElement('dl');
    help.className = 'suite-palette-help';
    help.setAttribute('aria-label', 'Command palette keyboard shortcuts');
    for (const [keys, action] of [['↑↓', 'navigate'], ['Enter', 'run']]) {
        const key = doc.createElement('dt');
        const kbd = doc.createElement('kbd');
        kbd.textContent = keys;
        key.appendChild(kbd);
        const description = doc.createElement('dd');
        description.textContent = action;
        help.append(key, description);
    }
    // The footer hints name only two navigation keys; the full `?` cheatsheet
    // used to be discoverable only through a bare key. Offer a labelled button
    // on the same surface so pointer users can reach the help, and name it for
    // the action it performs rather than for the key itself.
    const shortcutsButton = doc.createElement('button');
    shortcutsButton.type = 'button';
    shortcutsButton.className = 'suite-palette-help-button';
    shortcutsButton.setAttribute('aria-label', 'Show keyboard shortcuts');
    shortcutsButton.setAttribute('aria-keyshortcuts', 'Shift+Slash');
    shortcutsButton.textContent = 'Keyboard shortcuts';
    shortcutsButton.addEventListener('click', () => {
        runPaletteAction(false, () => onShowShortcuts());
    });
    footer.append(count, help, shortcutsButton);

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
                runPaletteAction(true, () => onRun(command));
            });
            list.appendChild(option);
        });
        const countText = matches.length
            ? `${matches.length} command${matches.length === 1 ? '' : 's'}`
            : 'No matching commands';
        // The count is a persistent polite live region and render() runs on
        // every keystroke. Writing an unchanged message makes assistive tech
        // re-announce the same count, so only touch the text when it changes.
        if (count.textContent !== countText) count.textContent = countText;
        syncActive();
    };

    const move = (delta) => {
        if (!matches.length) return;
        activeIndex = (activeIndex + delta + matches.length) % matches.length;
        syncActive();
    };

    const close = (restoreFocus = false, { releaseGuard = true } = {}) => {
        if (!isOpen) return;
        isOpen = false;
        layer.close();
        // Drop the Back guard on every ordinary close path (Escape, Tab,
        // outside click, toggle, destroy): its marker entry is popped
        // without replaying navigation. On a Back dismissal the guard has
        // already cleared the registry, so this is a no-op there. Pick paths
        // pass releaseGuard:false and release after the action runs (see
        // runPaletteAction).
        if (releaseGuard) unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
        root.classList.add('hidden');
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        // Every dismissal path funnels through close(); the isOpen guard above
        // plus the no-op reset make the inert release exactly-once.
        restoreInert();
        restoreInert = () => {};
        // Only focus the opener while it is still live and visible; otherwise
        // hand focus to a still-connected control so it never lands on <body>.
        if (restoreFocus) {
            const target = resolvePaletteFocusTarget(previousFocus, doc, root);
            if (target && typeof target.focus === 'function') target.focus();
        }
        previousFocus = null;
    };

    // Pick path (option click, Enter, shortcuts footer): hide the palette
    // first so inert/focus release cleanly -- including when the action opens
    // the keyboard-shortcuts overlay, whose own inert marking must not see
    // this palette's siblings still marked -- but hold the Back guard while
    // the action runs, then release it. A synchronous navigation in the
    // action pushes its route entry above the marker, so the guard's sync()
    // leaves the marker alone instead of popping back over the pick (the
    // app-picker pattern); an action that opens a registered overlay keeps
    // the single shared marker armed for that overlay. Releasing in a
    // finally keeps the guard from stranding if the action throws, and a
    // palette reopened by the action keeps its fresh registration.
    const runPaletteAction = (restoreFocus, action) => {
        close(restoreFocus, { releaseGuard: false });
        try {
            action();
        } finally {
            if (!isOpen) unregisterHistoryDismiss(HISTORY_DISMISS_KEY);
        }
    };

    const open = () => {
        if (isOpen) {
            input.value = '';
            render('');
            input.focus();
            return;
        }
        isOpen = true;
        layer.open();
        previousFocus = doc.activeElement || null;
        root.classList.remove('hidden');
        input.value = '';
        input.setAttribute('aria-expanded', 'true');
        activeIndex = 0;
        render('');
        input.focus();
        // Arm the Back guard on reveal: Back closes the palette (restoring
        // focus like Escape, via close(true)) instead of replaying the suite
        // hash route underneath it. close() unregisters.
        registerHistoryDismiss(HISTORY_DISMISS_KEY, () => close(true));
        // Focus must be inside the dialog before its background is made inert:
        // hiding the focused opener first would strand it behind aria-hidden.
        restoreInert = inertDialogSiblings(root);
    };

    const runActive = () => {
        const command = matches[activeIndex];
        if (!command) return;
        runPaletteAction(true, () => onRun(command));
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
            if (!layer.claimEscape(event)) return;
            close(true);
        } else if (event.key === 'Tab') {
            // Dismiss on Tab and let the browser move focus on normally.
            close();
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
