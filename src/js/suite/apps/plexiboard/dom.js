/**
 * Tiny DOM builders shared by the PlexiBoard home and workspace surfaces.
 *
 * Kept dependency-free and lazy about `document` so every module that imports
 * these helpers stays safe to load in a non-browser context (the repo-wide
 * module-import sweep imports all of src/js in a browser-like environment, and
 * unit tests import these modules under happy-dom).
 */

/** @param {string} tag @param {string} [className] @param {string|null} [text] */
export function el(tag, className = '', text = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== null && text !== undefined) node.textContent = text;
    return node;
}

/**
 * A Phosphor icon element. The name is allow-listed so untrusted board data can
 * never inject arbitrary class names or markup.
 * @param {string} name Phosphor icon name with or without the `ph-` prefix.
 * @param {string} [className]
 */
export function icon(name, className = '') {
    const safe = String(name || 'file').replace(/^ph-/, '');
    const clean = /^[a-z0-9-]+$/.test(safe) ? safe : 'file';
    const node = el('i', `ph ph-${clean}${className ? ` ${className}` : ''}`);
    node.setAttribute('aria-hidden', 'true');
    return node;
}

/**
 * A `<button type="button">` with an optional icon and text label.
 * @param {string} label
 * @param {string|null} iconName
 * @param {Function} [onClick]
 * @param {string} [className]
 */
export function button(label, iconName = null, onClick = null, className = '') {
    const node = el('button', `btn btn-secondary${className ? ` ${className}` : ''}`, null);
    node.type = 'button';
    if (iconName) node.append(icon(iconName), document.createTextNode(' '));
    node.appendChild(document.createTextNode(String(label)));
    if (typeof onClick === 'function') node.addEventListener('click', onClick);
    return node;
}

/** A polite live region used for status announcements. */
export function liveRegion(text = '') {
    const node = el('div', 'plexiboard-live', text);
    node.setAttribute('aria-live', 'polite');
    node.setAttribute('role', 'status');
    return node;
}
