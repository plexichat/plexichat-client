/**
 * Human-readable shortcut hints -> ARIA `aria-keyshortcuts` values.
 *
 * Visual hints are written for sighted readers ("Ctrl/Cmd+K") while ARIA
 * expects space-separated chords built from spec key names ("Control+K
 * Meta+K"). Keeping the conversion in one pure helper lets purely visual
 * glyphs stay decorative while the action that owns them advertises the
 * equivalent keyboard path to assistive technology.
 */

const MODIFIERS = new Map([
    ['ctrl', 'Control'],
    ['control', 'Control'],
    ['⌃', 'Control'],
    ['cmd', 'Meta'],
    ['command', 'Meta'],
    ['meta', 'Meta'],
    ['⌘', 'Meta'],
    ['alt', 'Alt'],
    ['option', 'Alt'],
    ['⌥', 'Alt'],
    ['shift', 'Shift'],
    ['⇧', 'Shift'],
]);

const NAMED_KEYS = new Map([
    ['esc', 'Escape'],
    ['del', 'Delete'],
    ['ins', 'Insert'],
    ['space', 'Space'],
    ['pgup', 'PageUp'],
    ['pgdn', 'PageDown'],
    ['up', 'ArrowUp'],
    ['down', 'ArrowDown'],
    ['left', 'ArrowLeft'],
    ['right', 'ArrowRight'],
]);

function specKeys(token) {
    const key = String(token ?? '').trim();
    if (!key) return [];
    const lower = key.toLowerCase();
    if (MODIFIERS.has(lower)) return [MODIFIERS.get(lower)];
    if (NAMED_KEYS.has(lower)) return [NAMED_KEYS.get(lower)];
    if (/^arrow/i.test(key)) return [key.charAt(0).toUpperCase() + key.slice(1).toLowerCase()];
    return [key.length === 1 ? key.toUpperCase() : key];
}

/**
 * Convert a displayed shortcut hint into ARIA chords.
 * @param {string} shortcut - e.g. 'Ctrl/Cmd+K', 'Ctrl+Shift+P', 'V'.
 * @returns {string} Space-separated ARIA chords, or '' when unusable.
 */
export function toAriaKeyShortcuts(shortcut) {
    const raw = String(shortcut ?? '').trim();
    if (!raw) return '';
    const result = [];
    for (const group of raw.split(/\s*(?:,|\bor\b)\s*/i)) {
        const tokens = group.split('+').map((part) => part.trim()).filter(Boolean);
        if (!tokens.length) continue;
        let combos = [''];
        for (const token of tokens) {
            const options = token.split('/').flatMap(specKeys);
            if (!options.length) { combos = []; break; }
            const next = [];
            for (const combo of combos) {
                for (const option of options) next.push(combo ? `${combo}+${option}` : option);
            }
            combos = next;
        }
        for (const combo of combos) if (combo && !result.includes(combo)) result.push(combo);
    }
    return result.join(' ');
}
