/**
 * Small accessibility helpers shared by the suite chrome.
 *
 * The suite builds much of its interactive markup at runtime (app picker
 * tiles, recent-app chips, result rows). These helpers guarantee those
 * controls always get an accessible name, explicit roles and correct
 * expanded/controls wiring instead of relying on authors to remember every
 * attribute. They are DOM-only and dependency-free so they unit-test in
 * happy-dom without booting the shell.
 */

/**
 * Give an element an accessible name without clobbering an author-provided
 * one. Existing aria-label / aria-labelledby / visible text always win.
 *
 * @returns {boolean} true when a name was added
 */
export function ensureAccessibleName(element, name) {
    if (!element?.setAttribute || !name) return false;
    if (element.getAttribute('aria-label') || element.getAttribute('aria-labelledby')) return false;
    // trim() keeps whitespace-only icon containers from counting as a name.
    if (String(element.textContent || '').trim()) return false;
    if (element.title) return false;
    element.setAttribute('aria-label', String(name));
    return true;
}

/**
 * Wire a disclosure trigger to the region it controls.
 *
 * @returns {boolean} true when both sides could be wired
 */
export function setDisclosure(trigger, target, expanded, { role = null } = {}) {
    if (!trigger?.setAttribute || !target?.setAttribute) return false;
    if (!target.id) return false;
    trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    trigger.setAttribute('aria-controls', target.id);
    if (role) trigger.setAttribute('aria-haspopup', role);
    return true;
}

/** Mark a container as a labelled composite widget. */
export function setCompositeWidget(element, { role, label, labelledBy = null }) {
    if (!element?.setAttribute) return false;
    if (role) element.setAttribute('role', role);
    if (labelledBy) element.setAttribute('aria-labelledby', labelledBy);
    else if (label) element.setAttribute('aria-label', label);
    return true;
}

/**
 * Audit a subtree for interactive elements missing an accessible name.
 *
 * Used by unit tests and available at runtime for a development-time check;
 * returns data rather than mutating the DOM.
 *
 * @returns {Array<Element>} elements that have no discernible name
 */
export function findUnnamedInteractives(root) {
    if (!root?.querySelectorAll) return [];
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"]';
    return [...root.querySelectorAll(selector)].filter((element) => {
        if (element.getAttribute('aria-hidden') === 'true' || element.hidden || element.disabled) return false;
        if (element.getAttribute('aria-label')?.trim()) return false;
        if (element.getAttribute('aria-labelledby')?.trim()) return false;
        if (element.labels?.length) return false;
        if (element.getAttribute('title')?.trim()) return false;
        if (element.getAttribute('alt')?.trim()) return false;
        if (String(element.textContent || '').trim()) return false;
        // A placeholder is a hint, not an accessible name — leave it eligible
        // so nameInteractiveElements() can promote it to aria-label.
        return true;
    });
}

/**
 * Ensure every interactive element in a subtree has an accessible name,
 * deriving one from title / data-label / placeholder where possible.
 *
 * @returns {number} number of names added
 */
export function nameInteractiveElements(root) {
    let added = 0;
    for (const element of findUnnamedInteractives(root)) {
        const label = element.getAttribute('title')
            || element.getAttribute('data-label')
            || element.getAttribute('placeholder')
            || '';
        if (ensureAccessibleName(element, label)) added += 1;
    }
    return added;
}
