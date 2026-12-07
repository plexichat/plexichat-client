/**
 * Accessibility pass for the PlexiScribe ribbon.
 *
 * Icon-only ribbon buttons used to expose nothing but a native `title` to
 * assistive tech, and the tooltip disappeared entirely for keyboard and touch
 * users. This module gives every control a real accessible name, hides the
 * decorative phosphor glyphs from the accessibility tree, advertises keyboard
 * shortcuts, tracks toggle state with `aria-pressed`, and feeds a CSS tooltip
 * via `data-tooltip` so the label is visible on hover *and* focus.
 */

import { registerTooltip } from '../../ui/tooltip.js';

// Actions whose buttons represent an on/off or mutually-exclusive state.
const TOGGLE_ACTIONS = new Set([
    'bold', 'italic', 'underline', 'strikeThrough',
    'track-changes', 'print-layout', 'web-layout', 'toggle-ruler',
]);

// Actions that share one pressed state (Word-style mutually exclusive views).
const EXCLUSIVE_GROUPS = [
    ['print-layout', 'web-layout'],
];

const SHORTCUTS = {
    undo: 'Control+Z',
    redo: 'Control+Y',
    bold: 'Control+B',
    italic: 'Control+I',
    underline: 'Control+U',
    find: 'Control+F',
    replace: 'Control+H',
};

const FALLBACK_LABELS = {
    undo: 'Undo', redo: 'Redo', paste: 'Paste',
    'format-painter': 'Format Painter', 'clear-format': 'Clear All Formatting',
    find: 'Find', replace: 'Replace',
    'align-left': 'Align Left', 'align-center': 'Center',
    'align-right': 'Align Right', 'align-justify': 'Justify',
    'bullet-list': 'Bullet List', 'numbered-list': 'Numbered List',
    indent: 'Indent', outdent: 'Outdent',
    portrait: 'Portrait', landscape: 'Landscape',
    'print-layout': 'Print Layout', 'web-layout': 'Web Layout',
    'toggle-ruler': 'Ruler', 'zoom-in': 'Zoom In', 'zoom-out': 'Zoom Out',
    'prev-note': 'Previous note', 'next-note': 'Next note',
    'find-prev': 'Previous match', 'find-next': 'Next match',
    'find-close': 'Close find bar',
};

function labelFor(el) {
    const action = el.getAttribute && el.getAttribute('data-action');
    return (el.getAttribute('aria-label') || el.getAttribute('title') ||
        (el.textContent || '').trim() ||
        (action && FALLBACK_LABELS[action]) || action || '').trim();
}

function isIconOnly(el) {
    const text = Array.from(el.children || [])
        .filter((child) => child.tagName && child.tagName.toLowerCase() === 'span')
        .map((child) => (child.textContent || '').trim())
        .join('');
    const ownText = Array.from(el.childNodes || [])
        .filter((node) => node.nodeType === 3)
        .map((node) => (node.textContent || '').trim())
        .join('');
    return !text && !ownText;
}

/**
 * Annotate every ribbon/header control inside `root`.
 * Safe to call repeatedly — existing richer values are never overwritten.
 */
export function ensureAccessibleNames(root) {
    const scope = root || document;
    const controls = scope.querySelectorAll(
        '.plexiscribe-ribbon button, .plexiscribe-ribbon select, ' +
        '.plexiscribe-ribbon input, .plexiscribe-header button.icon-btn, ' +
        '[data-action="find-prev"], [data-action="find-next"], [data-action="find-close"]'
    );
    controls.forEach((el) => {
        const label = labelFor(el);
        if (label) {
            if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', label);
            if (!el.getAttribute('title')) el.setAttribute('title', label);
        }
        if (el.tagName && el.tagName.toLowerCase() === 'button' && !el.getAttribute('type')) {
            el.setAttribute('type', 'button');
        }
        // Decorative icons must not be announced as stray text/glyph names.
        (el.querySelectorAll ? el.querySelectorAll('i.ph, i[class*="ph-"]') : []).forEach((icon) => {
            icon.setAttribute('aria-hidden', 'true');
        });
        if (el.tagName && el.tagName.toLowerCase() === 'button' &&
            isIconOnly(el) && el.querySelector('i') && label) {
            const shortcut = SHORTCUTS[el.getAttribute('data-action')];
            const tip = shortcut ? label + ' (' + shortcut + ')' : label;
            el.setAttribute('data-tooltip', tip);
            // The attribute used to be inert: no CSS rule consumed it and no
            // script wired it, so sighted users saw no tooltip on hover/focus
            // and assistive tech got no role="tooltip" association. Use the
            // shared accessible tooltip (hover + focus + Escape + viewport
            // clamp). registerTooltip detaches any prior bubble on this node,
            // keeping repeated ensureAccessibleNames() calls idempotent.
            registerTooltip(el, tip);
            // A native title would be announced again alongside the linked
            // role="tooltip" description; the custom bubble replaces it.
            el.removeAttribute('title');
        }
        if (el.hasAttribute && el.hasAttribute('data-action') &&
            TOGGLE_ACTIONS.has(el.getAttribute('data-action')) &&
            !el.hasAttribute('aria-pressed')) {
            el.setAttribute('aria-pressed', el.classList.contains('active') ? 'true' : 'false');
        }
        if (el.hasAttribute && SHORTCUTS[el.getAttribute('data-action')] &&
            !el.getAttribute('aria-keyshortcuts')) {
            el.setAttribute('aria-keyshortcuts', SHORTCUTS[el.getAttribute('data-action')]);
        }
    });
    return controls;
}

/** Sync aria-pressed after a ribbon action toggles visual `.active` state. */
export function syncToggleState(action, root) {
    const scope = root || document;
    let actions = [action];
    for (const group of EXCLUSIVE_GROUPS) {
        if (group.indexOf(action) !== -1) actions = group;
    }
    actions.forEach((name) => {
        scope.querySelectorAll('[data-action="' + name + '"]').forEach((el) => {
            if (TOGGLE_ACTIONS.has(name)) {
                el.setAttribute('aria-pressed', el.classList.contains('active') ? 'true' : 'false');
            }
        });
    });
}

/** Mark a specific control's active/pressed state in one call. */
export function setToggleActive(el, active) {
    if (!el) return;
    el.classList.toggle('active', !!active);
    el.setAttribute('aria-pressed', active ? 'true' : 'false');
}
