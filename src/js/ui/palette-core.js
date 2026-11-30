/**
 * Shared command palette core with recency weighting, grouped sections,
 * subcommands and keyboard-hint rendering.
 *
 * Framework-free and app-agnostic. Pure helpers (`filterCommands`,
 * `rankCommands`, `groupCommands`, `renderKeyboardHint`, `isPaletteShortcut`)
 * are exported so ranking/grouping can be unit-tested without a DOM. The
 * controller (`createCommandPalette`) renders a combobox/listbox pattern with
 * focus restoration and a navigable breadcrumb for subcommand levels.
 */

import { isEditableTarget } from '../app/shortcut-guard.js';

export const DEFAULT_GROUP = 'Other';
const RECENCY_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Hard cap on cached per-command haystacks. A fixed LRU bound keeps palette
 * memory predictable while letting the small hot command set keep hitting.
 */
export const PALETTE_CORE_HAYSTACK_CACHE_CAP = 512;

/** Bounded LRU: command object -> { parts, lower }. */
export const paletteCoreHaystackCache = new Map();

/** Diagnostics: how many haystacks were actually built (cache misses). */
export const paletteCoreHaystackComputes = { count: 0 };

/**
 * Bounded memo for the per-keystroke query token splitter.
 *
 * `input.addEventListener('input', render)` in `createCommandPalette` routes
 * every keystroke through `rankCommands` -> `filterCommands` ->
 * `searchTokens`, and scroll/selection repaints call it again with the exact
 * same query. `searchTokens` used to allocate a fresh lowercased/split/filtered
 * array on every one of those calls. Tokenization is a pure function of the
 * query string and the emitted array is immutable to callers (`tokens.every`
 * is the only consumer), so a bounded LRU keyed by the exact query string
 * removes that repeated work without changing filtering behaviour. No command
 * data or user identity is part of the key, so nothing cross-user can leak.
 */
export const PALETTE_CORE_TOKEN_CACHE_CAP = 128;
export const paletteCoreTokenCache = new Map();
export const paletteCoreTokenComputes = { count: 0 };

/** Test/maintenance helper: drop every cached token array and reset diagnostics. */
export function clearPaletteCoreTokenCache() {
    paletteCoreTokenCache.clear();
    paletteCoreTokenComputes.count = 0;
}

/** True when two arrays of values are element-for-element identical. */
function sameParts(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
        // Object.is also treats NaN as equal to itself (stringified as "NaN").
        if (!Object.is(a[i], b[i])) return false;
    }
    return true;
}

export function searchTokens(query) {
    const key = String(query || '');
    const cached = paletteCoreTokenCache.get(key);
    if (cached !== undefined) {
        // Refresh LRU recency; the frozen token array is safe to share.
        paletteCoreTokenCache.delete(key);
        paletteCoreTokenCache.set(key, cached);
        return cached;
    }
    const tokens = Object.freeze(key.toLowerCase().trim().split(/\s+/).filter(Boolean));
    paletteCoreTokenComputes.count += 1;
    if (paletteCoreTokenCache.size >= PALETTE_CORE_TOKEN_CACHE_CAP) {
        const oldest = paletteCoreTokenCache.keys().next().value;
        if (oldest !== undefined) paletteCoreTokenCache.delete(oldest);
    }
    paletteCoreTokenCache.set(key, tokens);
    return tokens;
}

/**
 * Return the lowercased search haystack for `command`, building it only when
 * the command's searchable text actually changed. The source fields are read
 * and compared on every hit, but the array filter, join and lowercase are
 * skipped. The emitted string is byte-for-byte identical to the old inline
 * derivation in `filterCommands`. Cache keys are the command objects
 * themselves (a cheap pointer lookup), each entry carries the exact field
 * values it was built from so in-place edits can never return stale data,
 * and the fixed cap bounds memory for long command registries.
 *
 * @param {object} command
 * @returns {string}
 */
export function searchableText(command) {
    const hint = command.hint || command.keys;
    const hintText = Array.isArray(hint) ? hint.join(' ') : (hint || '');
    const parts = [
        command.label,
        command.id,
        command.group,
        ...(command.keywords || []),
        hintText,
    ];
    const cached = paletteCoreHaystackCache.get(command);
    if (cached && sameParts(cached.parts, parts)) {
        // Refresh recency without changing the (immutable) cached value.
        paletteCoreHaystackCache.delete(command);
        paletteCoreHaystackCache.set(command, cached);
        return cached.lower;
    }
    const lower = parts.filter(Boolean).join(' ').toLowerCase();
    if (paletteCoreHaystackCache.size >= PALETTE_CORE_HAYSTACK_CACHE_CAP) {
        const oldest = paletteCoreHaystackCache.keys().next().value;
        if (oldest !== undefined) paletteCoreHaystackCache.delete(oldest);
    }
    paletteCoreHaystackComputes.count += 1;
    paletteCoreHaystackCache.set(command, { parts: parts.slice(), lower });
    return lower;
}

/** Test/maintenance helper: drop every cached haystack and reset diagnostics. */
export function clearPaletteCoreHaystackCache() {
    paletteCoreHaystackCache.clear();
    paletteCoreHaystackComputes.count = 0;
}

/** Case-insensitive, multi-token substring filter. Pure. */
export function filterCommands(commands, query) {
    const tokens = searchTokens(query);
    if (tokens.length === 0) return (commands || []).slice();
    return (commands || []).filter((command) => {
        const haystack = searchableText(command);
        return tokens.every((token) => haystack.includes(token));
    });
}

function matchScore(command, query) {
    const q = String(query || '').toLowerCase().trim();
    if (!q) return 0;
    const label = String(command.label || '').toLowerCase();
    let score = 1;
    if (label === q) score += 8;
    else if (label.startsWith(q)) score += 5;
    else if (label.includes(q)) score += 2;
    if (command.group && String(command.group).toLowerCase().includes(q)) score += 1;
    return score;
}

function recencyBoost(command, usage, now) {
    const entry = usage && usage[command.id];
    if (!entry) return 0;
    const lastUsed = Number(entry.lastUsed) || 0;
    const age = Math.max(0, now - lastUsed);
    // Exponential decay over roughly one week plus a saturating frequency term.
    const freshness = Math.exp(-age / RECENCY_WEEK_MS);
    const count = Math.max(0, Number(entry.count) || 0);
    const frequency = Math.min(1, Math.log2(1 + count) / 5);
    return 4 * freshness + 2 * frequency;
}

/**
 * Filter then rank commands. Ties keep their original order for stability.
 * @param {object[]} commands
 * @param {string} query
 * @param {object} [usage] - Map of id -> { count, lastUsed }.
 * @param {number} [now=Date.now()] - Injectable clock for deterministic tests.
 * @returns {object[]} Ranked commands.
 */
export function rankCommands(commands, query, usage = {}, now = Date.now()) {
    return filterCommands(commands, query)
        .map((command, index) => ({
            command,
            index,
            score: matchScore(command, query) + recencyBoost(command, usage, now),
        }))
        .sort((a, b) => (b.score - a.score) || (a.index - b.index))
        .map((entry) => entry.command);
}

/** Group commands by `group` (default 'Other'), preserving first-seen order. */
export function groupCommands(commands) {
    const groups = [];
    const byName = new Map();
    for (const command of commands || []) {
        const name = command.group || DEFAULT_GROUP;
        let group = byName.get(name);
        if (!group) {
            group = { name, commands: [] };
            byName.set(name, group);
            groups.push(group);
        }
        group.commands.push(command);
    }
    return groups;
}

/**
 * Render `keys`/`hint` metadata as <kbd> elements inside a wrapper.
 * @param {string|string[]} keys - e.g. 'Ctrl K' or ['Ctrl', 'K'].
 * @param {Document} [doc=document]
 * @returns {HTMLElement} Wrapper element.
 */
export function renderKeyboardHint(keys, doc = document) {
    const wrap = doc.createElement('span');
    wrap.className = 'pcx-palette-hint';
    const list = Array.isArray(keys) ? keys : String(keys || '').trim().split(/\s+/);
    for (const key of list) {
        if (!key) continue;
        const kbd = doc.createElement('kbd');
        kbd.className = 'pcx-palette-kbd';
        kbd.textContent = key;
        wrap.appendChild(kbd);
    }
    return wrap;
}

/**
 * Ctrl/Cmd+K with no other modifiers.
 *
 * The palette wires this predicate to its document-level keydown listener.
 * Reject editable targets so typing in a composer, search field or
 * contenteditable editor never toggles the palette and discards text.
 */
export function isPaletteShortcut(event) {
    if (isEditableTarget(event?.target)) return false;
    return Boolean(
        event
        && (event.ctrlKey || event.metaKey)
        && !event.shiftKey
        && !event.altKey
        && (event.key === 'k' || event.key === 'K')
    );
}

/** In-memory recency store; injectable into the palette for persistence. */
export function createUsageStore(initial = {}) {
    const usage = Object.create(null);
    for (const [id, entry] of Object.entries(initial || {})) {
        usage[id] = { count: Number(entry.count) || 0, lastUsed: Number(entry.lastUsed) || 0 };
    }
    return {
        record(id, now = Date.now()) {
            const previous = usage[id] || { count: 0, lastUsed: 0 };
            usage[id] = { count: previous.count + 1, lastUsed: now };
        },
        get(id) {
            return usage[id] ? { ...usage[id] } : null;
        },
        snapshot() {
            const copy = {};
            for (const id of Object.keys(usage)) copy[id] = { ...usage[id] };
            return copy;
        },
        clear() {
            for (const id of Object.keys(usage)) delete usage[id];
        },
    };
}

/**
 * Create a command palette controller.
 *
 * @param {object} [options]
 * @param {Document} [options.doc] - Document to build into (defaults to global).
 * @param {HTMLElement} [options.root] - Existing root element; created when omitted.
 * @param {object[]|Function} [options.commands=[]] - Commands or a getter.
 *   Each command: { id, label, group, keywords, hint|keys, children?, run? }.
 * @param {Function} [options.onRun] - Called with the executed leaf command.
 * @param {object} [options.usage] - Store from createUsageStore().
 * @param {Function} [options.now] - Clock for ranking.
 * @param {string} [options.placeholder] - Input placeholder.
 * @returns {object} Controller with open/close/toggle/isOpen/render/destroy.
 */
export function createCommandPalette(options = {}) {
    const doc = options.doc || document;
    const baseId = `pcx-palette-${Math.random().toString(36).slice(2)}`;
    const root = options.root || (() => {
        const element = doc.createElement('div');
        doc.body.appendChild(element);
        return element;
    })();
    const getCommands = typeof options.commands === 'function'
        ? options.commands
        : () => options.commands || [];
    const onRun = typeof options.onRun === 'function' ? options.onRun : () => {};
    const usage = options.usage || createUsageStore();
    const now = typeof options.now === 'function' ? options.now : () => Date.now();
    const listId = `${baseId}-list`;

    let isOpen = false;
    let breadcrumbs = [];
    let visible = [];
    let activeIndex = 0;
    let previouslyFocused = null;

    root.classList.add('pcx-palette', 'is-hidden');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Command palette');

    const backdrop = doc.createElement('div');
    backdrop.className = 'pcx-palette-backdrop';
    backdrop.setAttribute('aria-hidden', 'true');

    const panel = doc.createElement('div');
    panel.className = 'pcx-palette-panel';

    const crumbs = doc.createElement('nav');
    crumbs.className = 'pcx-palette-breadcrumbs';
    crumbs.setAttribute('aria-label', 'Command palette location');

    const input = doc.createElement('input');
    input.type = 'text';
    input.className = 'pcx-palette-input';
    input.placeholder = options.placeholder || 'Type a command…';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-controls', listId);
    input.setAttribute('aria-label', 'Search commands');

    const list = doc.createElement('div');
    list.id = listId;
    list.className = 'pcx-palette-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Commands');

    const empty = doc.createElement('div');
    empty.className = 'pcx-palette-empty';
    empty.textContent = 'No matching commands';
    empty.hidden = true;
    // A persistent polite status region so a no-match query is announced to
    // screen-reader users instead of only toggling a hidden div.
    empty.setAttribute('role', 'status');
    empty.setAttribute('aria-live', 'polite');
    empty.setAttribute('aria-atomic', 'true');

    panel.append(crumbs, input, list, empty);
    root.append(backdrop, panel);

    function commandsAtLevel() {
        let level = getCommands();
        for (const id of breadcrumbs) {
            const parent = level.find((command) => command.id === id);
            if (!parent || !Array.isArray(parent.children)) return [];
            level = parent.children;
        }
        return level;
    }

    function renderBreadcrumbs() {
        crumbs.textContent = '';
        const all = doc.createElement('button');
        all.type = 'button';
        all.className = 'pcx-palette-crumb';
        all.textContent = 'All commands';
        all.disabled = breadcrumbs.length === 0;
        all.addEventListener('click', () => {
            breadcrumbs = [];
            input.value = '';
            renderBreadcrumbs();
            render();
            input.focus();
        });
        crumbs.appendChild(all);

        let level = getCommands();
        breadcrumbs.forEach((id, index) => {
            const parent = level.find((command) => command.id === id);
            const separator = doc.createElement('span');
            separator.className = 'pcx-palette-crumb-sep';
            separator.setAttribute('aria-hidden', 'true');
            separator.textContent = '›';
            crumbs.appendChild(separator);

            const button = doc.createElement('button');
            button.type = 'button';
            button.className = 'pcx-palette-crumb';
            button.textContent = parent ? parent.label : id;
            button.disabled = index === breadcrumbs.length - 1;
            button.addEventListener('click', () => {
                breadcrumbs = breadcrumbs.slice(0, index + 1);
                input.value = '';
                renderBreadcrumbs();
                render();
                input.focus();
            });
            crumbs.appendChild(button);
            if (parent && Array.isArray(parent.children)) level = parent.children;
        });
    }

    function updateActive() {
        visible.forEach((entry, index) => {
            const active = index === activeIndex;
            entry.element.classList.toggle('is-active', active);
            entry.element.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (visible[activeIndex]) {
            const activeElement = visible[activeIndex].element;
            input.setAttribute('aria-activedescendant', activeElement.id);
            // The input keeps focus (combobox + aria-activedescendant model);
            // scroll just the list far enough to reveal the active option.
            if (typeof activeElement.scrollIntoView === 'function') {
                activeElement.scrollIntoView({ block: 'nearest' });
            }
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    }

    function render() {
        const ranked = rankCommands(commandsAtLevel(), input.value, usage.snapshot(), now());
        list.textContent = '';
        visible = [];
        let optionIndex = 0;

        for (const group of groupCommands(ranked)) {
            const section = doc.createElement('div');
            section.className = 'pcx-palette-group';

            const label = doc.createElement('div');
            label.className = 'pcx-palette-group-label';
            label.id = `${baseId}-group-${optionIndex}`;
            label.textContent = group.name;
            section.appendChild(label);

            for (const command of group.commands) {
                const item = doc.createElement('div');
                item.id = `${baseId}-opt-${optionIndex}`;
                item.className = 'pcx-palette-item';
                item.setAttribute('role', 'option');
                item.setAttribute('aria-selected', 'false');

                const title = doc.createElement('span');
                title.className = 'pcx-palette-item-label';
                title.textContent = command.label;
                item.appendChild(title);

                if (Array.isArray(command.children) && command.children.length) {
                    item.classList.add('pcx-palette-item--parent');
                    const arrow = doc.createElement('span');
                    arrow.className = 'pcx-palette-submenu-arrow';
                    arrow.setAttribute('aria-hidden', 'true');
                    arrow.textContent = '›';
                    item.appendChild(arrow);
                }

                const hint = command.hint || command.keys;
                if (hint) item.appendChild(renderKeyboardHint(hint, doc));

                item.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    activeIndex = visible.findIndex((entry) => entry.command === command);
                    updateActive();
                    activate();
                });
                section.appendChild(item);
                visible.push({ command, element: item });
                optionIndex += 1;
            }
            list.appendChild(section);
        }

        empty.hidden = visible.length > 0;
        // Clear stale "no results" text while hidden so the live region does
        // not re-announce an old message on the next render.
        empty.textContent = visible.length > 0 ? '' : 'No matching commands';
        activeIndex = 0;
        updateActive();
    }

    function goBack() {
        if (!breadcrumbs.length) return false;
        breadcrumbs.pop();
        input.value = '';
        renderBreadcrumbs();
        render();
        return true;
    }

    function activate() {
        const entry = visible[activeIndex];
        if (!entry) return;
        const command = entry.command;
        if (Array.isArray(command.children) && command.children.length) {
            breadcrumbs.push(command.id);
            input.value = '';
            renderBreadcrumbs();
            render();
            return;
        }
        usage.record(command.id, now());
        const result = onRun(command);
        close();
        return result;
    }

    function onInput(event) {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (visible.length) activeIndex = (activeIndex + 1) % visible.length;
            updateActive();
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (visible.length) activeIndex = (activeIndex - 1 + visible.length) % visible.length;
            updateActive();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            activate();
        } else if (event.key === 'ArrowRight') {
            const entry = visible[activeIndex];
            if (entry && Array.isArray(entry.command.children) && entry.command.children.length) {
                event.preventDefault();
                activate();
            }
        } else if (event.key === 'Backspace' && !input.value) {
            if (goBack()) event.preventDefault();
        } else if (event.key === 'Tab') {
            // Dismiss on Tab and let the browser move focus on normally.
            close();
        }
        // Escape is handled by the document-level listener only, so a single
        // press cannot both pop a breadcrumb and close the palette.
    }

    function onDocumentKey(event) {
        if (isPaletteShortcut(event)) {
            event.preventDefault();
            toggle();
        } else if (event.key === 'Escape' && isOpen) {
            event.preventDefault();
            if (!goBack()) close();
        }
    }

    function openPalette() {
        if (isOpen) return;
        previouslyFocused = doc.activeElement;
        breadcrumbs = [];
        input.value = '';
        isOpen = true;
        root.classList.remove('is-hidden');
        root.classList.add('is-open');
        input.setAttribute('aria-expanded', 'true');
        renderBreadcrumbs();
        render();
        doc.addEventListener('keydown', onDocumentKey, true);
        input.focus();
    }

    function close() {
        if (!isOpen) return;
        isOpen = false;
        root.classList.remove('is-open');
        root.classList.add('is-hidden');
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        doc.removeEventListener('keydown', onDocumentKey, true);
        if (previouslyFocused && doc.contains(previouslyFocused) && typeof previouslyFocused.focus === 'function') {
            previouslyFocused.focus();
        }
        previouslyFocused = null;
    }

    function toggle() {
        if (isOpen) close();
        else openPalette();
    }

    function destroy() {
        close();
        if (root.parentNode) root.parentNode.removeChild(root);
    }

    input.addEventListener('keydown', onInput);
    input.addEventListener('input', render);
    backdrop.addEventListener('click', close);

    return {
        element: root,
        input,
        list,
        open: openPalette,
        close,
        toggle,
        isOpen: () => isOpen,
        render,
        goBack,
        getUsage: () => usage.snapshot(),
        destroy,
    };
}
