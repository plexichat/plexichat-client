/**
 * Pure unsaved-criteria guard for the Regex Tester / filter-builder dialog.
 *
 * The #regex-builder-modal accepts typed criteria -- a regex pattern, test
 * content and the case/multiline flags. Its overlay, Cancel/X and (previously
 * unwired) Escape paths simply hid the dialog, silently dropping that work,
 * and there was no dirty state for an applied test or a reset to clear. The
 * lifecycle is kept as plain state with no DOM so it is verifiable with
 * scalar stubs. The dialog wires `markDirty` to input/change, `mayClose` into
 * every dismissal path, and `clear` on an applied test and on reset.
 *
 * @module servers/parts/regex-draft
 */

export const REGEX_DISCARD_MESSAGE = 'You have unsaved regex criteria. Discard them?';

/**
 * Decide whether a dirty criteria set may be discarded. Fails closed when no
 * confirmer is available so typed criteria are never lost silently.
 * @param {boolean} dirty
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscardRegexDraft(dirty, confirmer) {
  if (!dirty) return true;
  if (typeof confirmer !== 'function') return false;
  return confirmer(REGEX_DISCARD_MESSAGE) === true;
}

/**
 * The dirty state of one regex-builder dialog, held outside the DOM so it
 * survives re-renders and can be exercised without a DOM.
 * @returns {{markDirty: Function, clear: Function, isDirty: Function, mayClose: Function}}
 */
export function createRegexDraftGuard() {
  let dirty = false;
  return {
    markDirty() { dirty = true; return dirty; },
    clear() { dirty = false; return dirty; },
    isDirty() { return dirty; },
    mayClose(confirmer) {
      if (!dirty) return true;
      // Only an explicit confirmation (or an applied/reset criteria set that
      // called clear()) may dismiss the dialog. Cancelling keeps the draft.
      if (!mayDiscardRegexDraft(true, confirmer)) return false;
      dirty = false;
      return true;
    },
  };
}
