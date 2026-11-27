/**
 * Discoverable keyboard-shortcut cheatsheet for the PlexiSuite shell.
 *
 * The catalogue is data so the overlay, the help command and any future
 * documentation surface stay in sync. Activation is kept separate from the
 * shell so the trigger rules can be unit-tested.
 */

export const SUITE_SHORTCUTS = Object.freeze([
    { id: 'palette', keys: 'Ctrl / Cmd + K', label: 'Open the command palette', group: 'Global' },
    { id: 'help', keys: '?', label: 'Show keyboard shortcuts', group: 'Global' },
    { id: 'dismiss', keys: 'Esc', label: 'Close a palette, menu or overlay', group: 'Global' },
    { id: 'rail', keys: '↑ / ↓', label: 'Move between apps in the rail', group: 'Navigation' },
    { id: 'ribbon', keys: '← / →', label: 'Move between ribbon commands', group: 'Navigation' },
    { id: 'search-clear', keys: 'Esc', label: 'Clear the global search', group: 'Search' },
]);

/**
 * True for the standalone `?` key, ignoring chords and typing targets.
 * Shift+/ is accepted for layouts that require the modifier.
 */
export function isHelpShortcut(event) {
    if (!event || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.key === '?') return true;
    return event.key === '/' && Boolean(event.shiftKey);
}

/** True when a key event originated in an editable control. */
export function isTypingTarget(target) {
    if (!target || typeof target.closest !== 'function') return false;
    if (target.closest('input, textarea, select')) return true;
    const editable = target.closest('[contenteditable]');
    return Boolean(editable) && editable.getAttribute('contenteditable') !== 'false';
}

/** @returns {{group: string, items: object[]}[]} preserving catalogue order */
export function groupShortcuts(shortcuts = SUITE_SHORTCUTS) {
    const groups = new Map();
    for (const shortcut of shortcuts || []) {
        const key = shortcut.group || 'General';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(shortcut);
    }
    return [...groups].map(([group, items]) => ({ group, items }));
}

/**
 * Build the `?` overlay inside `root`.
 *
 * @param {{root: HTMLElement, doc?: Document, shortcuts?: object[]}} options
 */
export function createShortcutOverlay({
    root,
    doc = typeof document !== 'undefined' ? document : null,
    shortcuts = SUITE_SHORTCUTS,
} = {}) {
    const empty = { open() {}, close() {}, toggle() {}, isOpen: () => false };
    if (!root || !doc) return empty;

    let isOpen = false;
    let previousFocus = null;

    root.classList.add('suite-shortcuts-overlay');
    root.classList.add('hidden');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Keyboard shortcuts');

    const panel = doc.createElement('div');
    panel.className = 'suite-shortcuts-panel';
    // The panel is a height-bounded scroll viewport whose shortcut rows
    // have no focusable descendants. Make it a focusable, named region so
    // keyboard and AT users can scroll to off-screen shortcuts.
    panel.setAttribute('tabindex', '0');
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'Keyboard shortcuts');
    const head = doc.createElement('div');
    head.className = 'suite-shortcuts-head';
    const title = doc.createElement('h2');
    title.textContent = 'Keyboard shortcuts';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'suite-shortcuts-close';
    close.setAttribute('aria-label', 'Close keyboard shortcuts');
    close.textContent = '×';
    head.append(title, close);
    panel.appendChild(head);

    for (const { group, items } of groupShortcuts(shortcuts)) {
        const section = doc.createElement('section');
        section.className = 'suite-shortcuts-group';
        section.setAttribute('aria-label', `${group} shortcuts`);
        const heading = doc.createElement('h3');
        heading.textContent = group;
        section.appendChild(heading);
        const list = doc.createElement('dl');
        for (const shortcut of items) {
            const key = doc.createElement('dt');
            const kbd = doc.createElement('kbd');
            kbd.textContent = shortcut.keys;
            key.appendChild(kbd);
            const description = doc.createElement('dd');
            description.textContent = shortcut.label;
            list.append(key, description);
        }
        section.appendChild(list);
        panel.appendChild(section);
    }
    root.appendChild(panel);

    const doClose = (restoreFocus = false) => {
        if (!isOpen) return;
        isOpen = false;
        root.classList.add('hidden');
        if (restoreFocus && previousFocus && typeof previousFocus.focus === 'function') {
            previousFocus.focus();
        }
        previousFocus = null;
    };
    const doOpen = () => {
        if (isOpen) return;
        isOpen = true;
        previousFocus = doc.activeElement || null;
        root.classList.remove('hidden');
        close.focus();
    };

    close.addEventListener('click', () => doClose(true));
    root.addEventListener('mousedown', (event) => {
        if (event.target === root) doClose(true);
    });
    root.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            doClose(true);
        }
    });

    return {
        open: doOpen,
        close: doClose,
        toggle: () => (isOpen ? doClose(true) : doOpen()),
        isOpen: () => isOpen,
    };
}
