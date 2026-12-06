/**
 * Shared PlexiSuite action registry.
 *
 * Suite chrome (command palette, keyboard shortcuts, ribbon) needs one
 * canonical list of named commands so a single registration lights up every
 * surface. Keep the registry implementation free of DOM access: the shell
 * registers actions, and presentation layers read them back through
 * `listSuiteActions()` / `runSuiteAction()`.
 */

const registry = new Map();

/**
 * Register (or replace) a suite action.
 *
 * @param {{id: string, label: string, group?: string, hint?: string,
 *   keywords?: string[], icon?: string, run: Function}} action
 * @returns {object|null} the frozen action, or null for an invalid descriptor
 */
export function registerSuiteAction(action) {
    if (!action || typeof action.id !== 'string' || !action.id.trim()) return null;
    if (typeof action.run !== 'function') return null;
    const entry = Object.freeze({
        id: action.id,
        label: String(action.label || action.id),
        group: action.group ? String(action.group) : '',
        hint: action.hint ? String(action.hint) : '',
        keywords: Array.isArray(action.keywords) ? action.keywords.map(String) : [],
        icon: action.icon ? String(action.icon) : '',
        run: action.run,
    });
    registry.set(entry.id, entry);
    return entry;
}

/** @returns {boolean} true when an action was removed */
export function unregisterSuiteAction(id) {
    return registry.delete(String(id));
}

/** @returns {object|null} */
export function getSuiteAction(id) {
    return registry.get(String(id)) || null;
}

/** @returns {object[]} currently registered actions, in registration order */
export function listSuiteActions() {
    return [...registry.values()];
}

/** Remove every action. Intended for isolated test harnesses. */
export function clearSuiteActions() {
    registry.clear();
}

/**
 * Invoke a registered action by id.
 *
 * @returns {boolean} false when the id is unknown (callers can fall back)
 */
export function runSuiteAction(id, ...args) {
    const action = getSuiteAction(id);
    if (!action) return false;
    action.run(...args);
    return true;
}
