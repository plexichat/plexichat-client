/**
 * aria-pressed sync for the message-search scope segmented control.
 *
 * The "This channel" / "This server" / "Everywhere" chips mirrored their
 * selected value only into the visual `.active` class, so assistive tech
 * announced three identically-labelled buttons with no pressed state, and the
 * value went stale whenever the shared modal was reopened. This DOM-only
 * helper keeps `aria-pressed` in lockstep with every visual state change. It
 * performs no DOM traversal and has no happy-dom dependency, so the state can
 * be asserted with scalar attribute checks.
 */

/** Write `aria-pressed` on a scope chip and return the exact string written. */
export function setScopePressed(button, pressed) {
    const value = pressed ? 'true' : 'false';
    if (button && typeof button.setAttribute === 'function') {
        button.setAttribute('aria-pressed', value);
    }
    return value;
}
