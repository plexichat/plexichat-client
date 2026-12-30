/**
 * Shared background-inerting for self-managed (ad-hoc) dialogs.
 *
 * The static modal service (`ui/modal.js`) and the dialog service
 * (`ui/dialog.js`) already inert the page behind a dialog while it is open.
 * In-app dialogs built ad hoc (PlexiStash, PlexiSum, PlexiScribe, artifact
 * editors, launcher conflict prompts) left the surrounding content fully
 * interactive: Tab walked out into the workspace and screen readers announced
 * content the user could not see.
 *
 * This applies the same `syncInertState`-style protection to any ad-hoc dialog
 * once it is attached: everything next to it in its parent is marked inert +
 * aria-hidden with a private marker. The returned function is idempotent and
 * restores only what this call added, so stacked dialogs and the shared modal
 * stack keep their own markers intact.
 */

export const DIALOG_INERT_MARKER = 'data-pcx-selfdialog-inerted';

/**
 * @param {Element} element the attached dialog element
 * @param {string} [marker] attribute used to remember what we disabled
 * @returns {() => void} idempotent restore function
 */
export function inertDialogSiblings(element, marker = DIALOG_INERT_MARKER) {
    if (!element || !element.parentElement) return () => {};
    const parent = element.parentElement;
    const changed = [];
    for (const sibling of Array.from(parent.children)) {
        if (sibling === element || sibling.hasAttribute(marker)) continue;
        // Remember what was already there. A lower layer (the shared modal
        // stack, or another dialog) may own the same protections, so restoring
        // must not hand the page back to the user while that layer is open.
        changed.push({
            sibling,
            wasInert: sibling.hasAttribute('inert'),
            priorAriaHidden: sibling.getAttribute('aria-hidden'),
        });
        sibling.setAttribute(marker, '');
        sibling.setAttribute('inert', '');
        sibling.setAttribute('aria-hidden', 'true');
    }
    let restored = false;
    return () => {
        if (restored) return;
        restored = true;
        for (const { sibling, wasInert, priorAriaHidden } of changed) {
            if (!sibling.hasAttribute(marker)) continue;
            sibling.removeAttribute(marker);
            if (!wasInert) sibling.removeAttribute('inert');
            if (priorAriaHidden === null) sibling.removeAttribute('aria-hidden');
            else sibling.setAttribute('aria-hidden', priorAriaHidden);
        }
    };
}
