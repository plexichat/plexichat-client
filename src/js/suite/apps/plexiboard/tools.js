/**
 * PlexiBoard canvas tool palette.
 *
 * Tools are declared once with their icon and keyboard shortcut. The palette
 * renders an explicit active state (`aria-pressed`, `is-active`, and a
 * `data-active-tool` hook) and keyboard shortcuts are scoped so typing in a
 * field or using a browser modifier never switches tools accidentally.
 */

import { el, icon } from './dom.js';
import { isEditableTarget } from '../../../app/shortcut-guard.js';

/** @type {{id: string, label: string, icon: string, shortcut: string}[]} */
export const BOARD_TOOLS = Object.freeze([
    Object.freeze({ id: 'select', label: 'Select', icon: 'cursor', shortcut: 'V' }),
    Object.freeze({ id: 'pen', label: 'Pen', icon: 'pencil', shortcut: 'P' }),
    Object.freeze({ id: 'sticky', label: 'Sticky note', icon: 'note', shortcut: 'N' }),
    Object.freeze({ id: 'shape', label: 'Shape', icon: 'square', shortcut: 'S' }),
    Object.freeze({ id: 'text', label: 'Text', icon: 'text-cursor', shortcut: 'T' }),
    Object.freeze({ id: 'connector', label: 'Connector', icon: 'line-segments', shortcut: 'C' }),
    Object.freeze({ id: 'frame', label: 'Frame', icon: 'frame', shortcut: 'F' }),
    Object.freeze({ id: 'pan', label: 'Pan', icon: 'hand', shortcut: 'H' }),
]);

const TOOL_IDS = new Set(BOARD_TOOLS.map((tool) => tool.id));
const SHORTCUT_TO_TOOL = new Map(BOARD_TOOLS.map((tool) => [tool.shortcut.toLowerCase(), tool.id]));

/** Bound an untrusted tool id to a known tool, defaulting to Select. */
export function normalizeTool(id) {
    return TOOL_IDS.has(id) ? id : 'select';
}

/** Resolve a keyboard key to a tool id (case-insensitive); null if unbound. */
export function toolForShortcut(key) {
    return SHORTCUT_TO_TOOL.get(String(key || '').toLowerCase()) || null;
}

/** True when a keyboard event originated in a text-entry target. */
export function isTypingTarget(target) {
    // One shared definition: text fields plus every editable contenteditable
    // value (true, empty and plaintext-only), including targets that do not
    // expose isContentEditable.
    return isEditableTarget(target);
}

/**
 * Render the tool palette.
 *
 * @param {Object} [options]
 * @param {string} [options.active]
 * @param {(id: string) => void} [options.onSelect]
 * @param {boolean} [options.disabled]
 * @param {Object[]} [options.tools]
 * @returns {HTMLElement}
 */
export function renderToolPalette({
    active = 'select',
    onSelect,
    disabled = false,
    tools = BOARD_TOOLS,
} = {}) {
    const root = el('div', 'plexiboard-tools');
    root.setAttribute('role', 'toolbar');
    root.setAttribute('aria-label', 'Canvas tools');
    root.dataset.activeTool = normalizeTool(active);

    for (const tool of tools) {
        const button = el('button', 'plexiboard-tool');
        button.type = 'button';
        button.dataset.tool = tool.id;
        const isActive = tool.id === root.dataset.activeTool;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
        button.title = `${tool.label} (${tool.shortcut})`;
        button.setAttribute('aria-label', button.title);
        button.disabled = Boolean(disabled);
        button.append(icon(tool.icon, 'plexiboard-tool-icon'));
        button.appendChild(el('span', 'plexiboard-tool-label', tool.label));
        button.appendChild(el('kbd', 'plexiboard-tool-shortcut', tool.shortcut));
        if (!disabled && typeof onSelect === 'function') {
            button.addEventListener('click', () => onSelect(tool.id));
        }
        root.appendChild(button);
    }
    return root;
}

/**
 * Set the active tool on a rendered palette (updates both DOM state and the
 * `data-active-tool` hook) so keyboard and pointer selection stay in sync.
 * @param {HTMLElement} palette
 * @param {string} toolId
 */
export function setActiveTool(palette, toolId) {
    if (!palette) return;
    const id = normalizeTool(toolId);
    palette.dataset.activeTool = id;
    palette.querySelectorAll('.plexiboard-tool').forEach((button) => {
        const isActive = button.dataset.tool === id;
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
}

/**
 * Attach keyboard shortcuts to a target (usually `document`).
 * Returns a detach function; ignores modifier keys and text-entry targets.
 *
 * @param {EventTarget} target
 * @param {{onSelect: (id: string) => void, enabled?: () => boolean}} handlers
 * @returns {() => void}
 */
export function attachToolShortcuts(target, { onSelect, enabled } = {}) {
    const handler = (event) => {
        if (typeof enabled === 'function' && !enabled()) return false;
        if (event.ctrlKey || event.metaKey || event.altKey) return false;
        if (isTypingTarget(event.target)) return false;
        const id = toolForShortcut(event.key);
        if (!id) return false;
        event.preventDefault();
        if (typeof onSelect === 'function') onSelect(id);
        return true;
    };
    target?.addEventListener?.('keydown', handler);
    return () => target?.removeEventListener?.('keydown', handler);
}
