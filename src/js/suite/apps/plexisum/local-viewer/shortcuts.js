/**
 * Shared keyboard-shortcut registry for PlexiSum ribbon actions.
 *
 * One registry per workspace maps human-readable combos ("Ctrl+Shift+E") to
 * handlers, exposes them in a searchable help overlay, and guards text inputs
 * so typing a value never triggers a ribbon command. Pure logic + DOM so the
 * whole surface is testable in happy-dom.
 */

import { inertDialogSiblings } from '../../../../ui/dialog-inert.js';

const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'];

/**
 * US-layout shifted characters -> their unshifted base key.
 *
 * A real keydown for the shortcut help binding (Shift+/) reports
 * `key: '?'`, not `key: '/'`, and Alt+Shift+1 reports `key: '!'`. Canonicalising
 * only through the raw `key` made those registered combos (`Shift+/`,
 * `Alt+Shift+1`..`9`) unreachable: the event combo never equalled the binding.
 * Layouts that produce the base character directly (`key: '1'` with Shift on
 * AZERTY) are unaffected -- the base keys are not in this map.
 */
const SHIFTED_BASE_KEYS = Object.freeze({
    '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7',
    '*': '8', '(': '9', ')': '0', '_': '-', '+': '=', '{': '[', '}': ']',
    '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '~': '`', '?': '/',
});

/** Normalize a combo string to a canonical, comparable form. */
export function normalizeCombo(combo) {
    const parts = String(combo || '').split('+').map((part) => part.trim()).filter(Boolean);
    const keys = new Set();
    for (const part of parts) {
        const lower = part.toLowerCase();
        // '?' is the shifted face of the '/' key: canonicalise every spelling
        // of the help chord ('?', 'Shift+?', 'Shift+/') to 'Shift+/'.
        if (part === '?') {
            keys.add('Shift');
            keys.add('/');
            continue;
        }
        const canonical = {
            control: 'Ctrl', ctrl: 'Ctrl', cmd: 'Meta', command: 'Meta',
            meta: 'Meta', option: 'Alt', alt: 'Alt', shift: 'Shift',
            plus: '+', space: ' ', esc: 'Escape', del: 'Delete',
        }[lower] || (part.length === 1 ? (SHIFTED_BASE_KEYS[part] || part.toUpperCase()) : part);
        keys.add(canonical);
    }
    return MODIFIER_ORDER.filter((key) => keys.has(key))
        .concat(Array.from(keys).filter((key) => !MODIFIER_ORDER.includes(key)))
        .join('+');
}

/** Build a combo string from a keyboard event. */
export function comboFromEvent(event) {
    let key = event.key === ' ' ? 'Space' : event.key;
    let shift = Boolean(event.shiftKey);
    if (key === '?') {
        // US Shift+/ yields '?'; some layouts yield '?' unshifted. Either way
        // it is the Shift+/ chord listed in the help overlay.
        shift = true;
        key = '/';
    } else if (typeof key === 'string' && key.length === 1 && SHIFTED_BASE_KEYS[key]
        && (shift || key === '+')) {
        // De-shift symbol/digit faces ('!' -> '1', '+' -> '=') so they match
        // bindings written with the base key. '+' is translated even without
        // Shift because a literal '+' cannot survive the join/split below.
        key = SHIFTED_BASE_KEYS[key];
    }
    const parts = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.altKey) parts.push('Alt');
    if (shift) parts.push('Shift');
    if (event.metaKey) parts.push('Meta');
    parts.push(key.length === 1 ? key.toUpperCase() : key);
    return normalizeCombo(parts.join('+'));
}

function isTextTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable === true) return true;
    // `isContentEditable` is not exposed by every target (plain objects,
    // embedded views) and an empty `contenteditable` attribute is spec-true.
    // Walk to the nearest editable host and read the attribute directly, the
    // same way the shared shortcut guard does.
    let host = typeof target.closest === 'function'
        ? target.closest('[contenteditable]')
        : null;
    if (!host && typeof target.getAttribute === 'function') host = target;
    if (!host) return false;
    const raw = host.getAttribute('contenteditable');
    if (raw === null || raw === undefined) return false;
    const value = String(raw).toLowerCase();
    return value === 'true' || value === '' || value === 'plaintext-only';
}

export function createShortcutRegistry() {
    const bindings = new Map();
    // Dispatch index: normalized combo -> bindings registered for that combo,
    // kept in the same order as `bindings` so first-match-wins is preserved.
    // This makes handleKey O(1) in the total shortcut count instead of
    // scanning every binding on every keypress. Bounded by the binding count
    // and kept in sync by register/unregister (no stale entries).
    const byCombo = new Map();
    const seqById = new Map(); // id -> stable first-registration order
    let nextSeq = 0;

    function addToIndex(binding) {
        let bucket = byCombo.get(binding.combo);
        if (!bucket) {
            bucket = [];
            byCombo.set(binding.combo, bucket);
        }
        const seq = seqById.get(String(binding.id));
        let at = bucket.length;
        while (at > 0 && seqById.get(String(bucket[at - 1].id)) > seq) at -= 1;
        bucket.splice(at, 0, binding);
    }

    function removeFromIndex(binding) {
        const bucket = byCombo.get(binding.combo);
        if (!bucket) return;
        const at = bucket.indexOf(binding);
        if (at !== -1) bucket.splice(at, 1);
        if (bucket.length === 0) byCombo.delete(binding.combo);
    }

    function register({ id, combo, label, handler, group = 'Actions', allowInInput = false } = {}) {
        if (!id || !combo) return null;
        const normalized = normalizeCombo(combo);
        const key = String(id);
        const previous = bindings.get(key);
        if (previous) {
            removeFromIndex(previous);
        } else {
            seqById.set(key, nextSeq += 1);
        }
        const binding = { id, combo: normalized, label: label || id, handler, group, allowInInput };
        bindings.set(key, binding);
        addToIndex(binding);
        return binding;
    }

    function unregister(id) {
        const key = String(id);
        const binding = bindings.get(key);
        if (!binding) return;
        removeFromIndex(binding);
        bindings.delete(key);
        seqById.delete(key);
    }

    function handleKey(event) {
        const binding = resolve(event);
        if (!binding) return null;
        event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
        binding.handler(event);
        return binding;
    }

    /**
     * First dispatchable binding for this event, without running it. Shared by
     * handleKey and by surfaces that suppress dispatch but still need to know
     * whether the chord belongs to the registry (the modal shortcut-help
     * overlay must consume its chords, not leak them to the browser defaults).
     */
    function resolve(event) {
        const bucket = byCombo.get(comboFromEvent(event));
        if (!bucket) return null;
        for (const binding of bucket) {
            if (typeof binding.handler !== 'function') continue;
            if (isTextTarget(event.target) && !binding.allowInInput) continue;
            return binding;
        }
        return null;
    }

    function list() {
        return Array.from(bindings.values()).map((binding) => ({ ...binding }));
    }

    function byId(id) {
        const binding = bindings.get(String(id));
        return binding ? { ...binding } : null;
    }

    function invoke(id) {
        const binding = bindings.get(String(id));
        if (typeof binding?.handler !== 'function') return false;
        binding.handler({});
        return true;
    }

    return { register, unregister, handleKey, resolve, list, byId, invoke, bindings, byCombo };
}

const HELP_COMBO = 'Shift+/';

/** The canonical PlexiSum ribbon catalog used by both workspaces. */
export const RIBBON_SHORTCUTS = [
    { id: 'export-dialog', combo: 'Ctrl+Shift+E', label: 'Export… (format and scope)' },
    // Ctrl+Shift+D belongs to the sheet-level "Duplicate sheet" action (grid
    // and sheet menu). The registry dispatches in the capture phase, so a
    // global binding on the same chord would make that shortcut unreachable.
    { id: 'export-csv', combo: 'Ctrl+Shift+C', label: 'Export CSV' },
    { id: 'export-xlsx', combo: 'Ctrl+Shift+X', label: 'Export XLSX' },
    { id: 'import-csv', combo: 'Ctrl+Shift+I', label: 'Import CSV' },
    { id: 'import-xlsx', combo: 'Ctrl+Alt+I', label: 'Import XLSX' },
    { id: 'download', combo: 'Ctrl+S', label: 'Download workbook file' },
    { id: 'upload', combo: 'Ctrl+Shift+U', label: 'Upload workbook file' },
    { id: 'snapshot', combo: 'Ctrl+Shift+T', label: 'Take snapshot' },
    { id: 'conflicts', combo: 'Ctrl+Shift+R', label: 'Review conflicts' },
    { id: 'search', combo: 'Ctrl+H', label: 'Search and replace' },
    // Help stays out of text fields on purpose: `?` is a printable character,
    // and the registry cancels the event for every binding it dispatches. With
    // allowInInput the formula bar (and every dialog input) could never type a
    // question mark -- pressing it opened this overlay and swallowed the key.
    { id: 'help', combo: HELP_COMBO, label: 'Keyboard shortcuts', group: 'Help' },
];

/**
 * Install a registry onto a workspace ctx. Every toolbar button without an
 * explicit shortcut gets a generated Alt+Shift+N binding so the help overlay
 * genuinely covers the whole ribbon.
 */
export function installShortcuts(ctx) {
    const { api, toolbar } = ctx;
    const registry = ctx.shortcuts || createShortcutRegistry();
    const known = new Set(RIBBON_SHORTCUTS.map((item) => item.id));
    const assignment = new Map();

    const actionMap = {
        'export-dialog': 'openExportDialog',
        'export-csv': 'exportCsv',
        'export-xlsx': 'exportXlsx',
        'import-csv': 'importCsv',
        'import-xlsx': 'importXlsx',
        download: 'downloadFile',
        upload: 'uploadWorkbookFile',
        snapshot: 'takeSnapshot',
        conflicts: 'openConflictResolver',
        search: 'openSearchReplace',
    };

    for (const action of RIBBON_SHORTCUTS) {
        const method = action.id === 'help' ? 'openShortcutHelp' : actionMap[action.id];
        registry.register({
            ...action,
            handler: () => {
                if (typeof api[method] === 'function') api[method]();
            },
        });
    }

    const buttons = toolbar && typeof toolbar.querySelectorAll === 'function'
        ? Array.from(toolbar.querySelectorAll('button'))
        : [];
    buttons.forEach((button, index) => {
        const declared = button.dataset.shortcut;
        if (declared) {
            const id = `ribbon-${declared}`;
            known.add(id);
            registry.register({
                id,
                combo: declared,
                label: button.getAttribute('aria-label') || button.textContent.trim(),
                group: 'Ribbon',
                handler: () => button.click(),
            });
            return;
        }
        if (index >= 9) return; // Alt+Shift+1..9; remaining buttons use their catalog action
        const combo = `Alt+Shift+${index + 1}`;
        const id = `ribbon-${index}`;
        if (known.has(id)) return;
        registry.register({
            id,
            combo,
            label: button.getAttribute('aria-label') || button.textContent.trim(),
            group: 'Ribbon',
            handler: () => button.click(),
        });
        button.title = `${button.title || button.textContent.trim()} (${combo})`;
        assignment.set(combo, id);
    });

    function openShortcutHelp(doc = globalThis.document) {
        const existing = doc.querySelector('.plexisum-shortcut-help');
        if (existing) {
            existing.focus();
            return existing;
        }
        // The overlay moves focus onto its Close button when it opens. Remember
        // the control that had focus so Escape / Close dismissal hands focus
        // back instead of dropping it to <body>.
        const prior = doc.activeElement;
        const helpOpener = (prior && prior !== doc.body && prior.isConnected !== false) ? prior : null;
        const overlay = doc.createElement('div');
        let restoreInert = () => {};
        function dismissHelp() {
            // Release the page before handing focus back: the opener may have
            // been inerted while the dialog was open.
            restoreInert();
            restoreInert = () => {};
            overlay.remove();
            if (helpOpener && helpOpener.isConnected !== false && typeof helpOpener.focus === 'function') {
                helpOpener.focus();
            }
        }
        overlay.className = 'plexisum-shortcut-help';
        const panel = doc.createElement('div');
        panel.className = 'pssh-dialog';
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-modal', 'true');
        panel.setAttribute('aria-labelledby', 'pssh-title');
        panel.tabIndex = -1;
        const heading = doc.createElement('h2');
        heading.id = 'pssh-title';
        heading.textContent = 'Keyboard shortcuts';
        panel.appendChild(heading);
        const groups = new Map();
        for (const binding of registry.list()) {
            if (!groups.has(binding.group)) groups.set(binding.group, []);
            groups.get(binding.group).push(binding);
        }
        for (const [group, items] of groups) {
            const section = doc.createElement('section');
            section.className = 'pssh-group';
            section.setAttribute('aria-label', `${group} shortcuts`);
            const title = doc.createElement('h3');
            title.textContent = group;
            section.appendChild(title);
            const list = doc.createElement('dl');
            for (const item of items) {
                const dt = doc.createElement('dt');
                dt.textContent = item.label;
                const dd = doc.createElement('dd');
                const kbd = doc.createElement('kbd');
                kbd.textContent = item.combo;
                dd.appendChild(kbd);
                list.append(dt, dd);
            }
            section.appendChild(list);
            panel.appendChild(section);
        }
        const close = doc.createElement('button');
        close.type = 'button';
        close.className = 'btn btn-primary pssh-close';
        close.textContent = 'Close';
        close.dataset.autofocus = 'true';
        close.addEventListener('click', dismissHelp);
        panel.appendChild(close);
        overlay.appendChild(panel);
        overlay.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') dismissHelp();
        });
        doc.body.appendChild(overlay);
        close.focus();
        // Declared modal (role=dialog, aria-modal=true): make the page behind
        // it inert so Tab cannot walk out and assistive tech cannot reach it.
        // Focus moved in first, so the still-focused opener is never inside
        // inert content. dismissHelp() restores on every close path.
        restoreInert = inertDialogSiblings(overlay);
        return overlay;
    }

    /** True while the modal shortcut-help overlay is mounted. */
    function helpOverlayOpen(doc = globalThis.document) {
        return Boolean(doc && typeof doc.querySelector === 'function'
            && doc.querySelector('.plexisum-shortcut-help'));
    }

    function onKeydown(event) {
        if (event.defaultPrevented) return;
        // The help overlay is a modal dialog. While it is open a ribbon chord
        // must not run the workspace behind it (Ctrl+S downloaded the workbook,
        // Ctrl+H opened search-replace under the dialog). Consume a chord the
        // registry owns so the browser default does not fire either; Escape and
        // the Close button stay with the overlay's own handlers.
        if (helpOverlayOpen()) {
            if (registry.resolve(event)) event.preventDefault();
            return;
        }
        registry.handleKey(event);
    }
    document.addEventListener('keydown', onKeydown, true);

    api.shortcuts = registry;
    api.openShortcutHelp = openShortcutHelp;
    api.disposeShortcuts = () => document.removeEventListener('keydown', onKeydown, true);

    return { registry, openShortcutHelp, assignment };
}
