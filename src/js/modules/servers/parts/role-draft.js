/**
 * Pure unsaved-draft guard for the Create/Edit Role dialog (#role-modal).
 *
 * The dialog accepts typed input (role name, colour, permission toggles) and
 * is dismissed by the shared overlay / [data-close] / Escape handlers, all of
 * which funnel through closeModal(). Without a veto on the modal, a user who
 * typed a value and then clicked X, Cancel, the overlay or pressed Escape
 * silently lost that input. This helper keeps the dirty-state lifecycle as
 * plain state with no DOM, so it can be exercised with scalar stubs. The
 * dialog wires `markDirty` to form input/change, `mayClose` into the modal
 * veto, and `clear` on a successful save and on every reopen.
 *
 * @module modules/servers/parts/role-draft
 */

export const ROLE_DISCARD_MESSAGE = 'You have unsaved changes. Discard them?';

/**
 * Decide whether a dirty role draft may be discarded. Fails closed when no
 * confirmer is available, so typed input is never discarded silently.
 * @param {boolean} dirty
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscardRoleDraft(dirty, confirmer) {
  if (!dirty) return true;
  if (typeof confirmer !== 'function') return false;
  return confirmer(ROLE_DISCARD_MESSAGE) === true;
}

/**
 * The dirty state of one role dialog, kept out of the DOM.
 * @returns {{markDirty: Function, clear: Function, isDirty: Function, mayClose: Function}}
 */
export function createRoleDraftGuard() {
  let dirty = false;
  return {
    markDirty() { dirty = true; return dirty; },
    clear() { dirty = false; return dirty; },
    isDirty() { return dirty; },
    mayClose(confirmer) {
      if (!dirty) return true;
      // A cancelled warning keeps the draft; a confirmed discard (or a
      // successful save that already called clear) may close the dialog.
      if (!mayDiscardRoleDraft(true, confirmer)) return false;
      dirty = false;
      return true;
    },
  };
}
