/**
 * aria-pressed sync for the PlexiStash preview fullscreen toggle.
 *
 * The fullscreen button declared `aria-pressed="false"` but only the click
 * path refreshed it: the F-key shortcut changed the real fullscreen state
 * without ever rewriting the announced state, so assistive technology kept
 * hearing the initial value. Sibling paths (click / fullscreenchange) kept
 * it in sync. This DOM-only helper derives the value from the live fullscreen
 * element and is used by both toggle paths, so no path leaves the button at
 * its initial value. Pure strings/booleans in and out; plain-stub testable
 * without a layout engine or a DOM deep-diff.
 */

/** True when `doc` reports `element` (or a descendant) as fullscreen. */
export function isFullscreen(doc, element) {
    return Boolean(
        doc && element && typeof element.contains === 'function' &&
        doc.fullscreenElement && element.contains(doc.fullscreenElement),
    );
}

/** Apply a fullscreen toggle's pressed state and return the exact value. */
export function setFullscreenPressed(button, pressed) {
    const value = pressed ? 'true' : 'false';
    if (button && typeof button.setAttribute === 'function') {
        button.setAttribute('aria-pressed', value);
    }
    return value;
}
