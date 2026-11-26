/**
 * aria-pressed sync for PlexiSum formatting toolbar toggle buttons.
 *
 * Bold / Italic / Underline and the three alignment buttons mirrored their
 * on/off state only into the visual `.is-active` class, so assistive tech
 * announced six indistinguishable buttons and the announced state went stale
 * on every cell selection / format change. This DOM-only helper keeps
 * `aria-pressed` in lockstep with the visual state on every sync path.
 *
 * @param {Element|null|undefined} button - toggle button (may be absent).
 * @param {boolean} pressed - whether the toggle is active.
 * @returns {'true'|'false'} the exact value written, for scalar assertions.
 */
export function setFormatPressed(button, pressed) {
    const value = pressed ? 'true' : 'false';
    if (button && typeof button.setAttribute === 'function') {
        button.setAttribute('aria-pressed', value);
    }
    return value;
}
