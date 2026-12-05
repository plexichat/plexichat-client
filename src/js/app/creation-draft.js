/**
 * Pure unsaved-draft guard for the create-server, join-server and
 * create-channel dialogs.
 *
 * Each dialog is a static form in app.html. Every dismissal -- the shared
 * Escape / overlay / [data-close] handlers in ui/modal.js and any programmatic
 * close -- funnels through closeModal(), which consults a modal's `_mayClose`
 * hook. Before this guard none of them had one, so typing a server name, a
 * channel name or an invite code and pressing Escape (or Back) silently
 * dropped the text. This module keeps the whole dirty-state lifecycle as
 * plain state with no DOM, so it can be exercised with scalar stubs. The
 * dialogs wire `markDirty` to form input/change events, `mayClose` into the
 * veto, and `clear` on a successful submit (and on a confirmed discard) so a
 * just-saved draft is never reported as unsaved.
 *
 * @module app/creation-draft
 */

export const CREATION_DISCARD_MESSAGE = 'You have unsaved changes. Discard them?';

/**
 * Decide whether a dirty draft may be discarded. Fails closed when no
 * confirmer is available, so typed input is never thrown away silently.
 * @param {boolean} dirty
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscardCreationDraft(dirty, confirmer) {
  if (!dirty) return true;
  if (typeof confirmer !== 'function') return false;
  return confirmer(CREATION_DISCARD_MESSAGE) === true;
}

/**
 * The dirty state of one creation dialog, kept out of the DOM so it survives
 * re-renders and can be unit tested with plain values.
 * @returns {{markDirty: Function, clear: Function, isDirty: Function, mayClose: Function}}
 */
export function createCreationDraftGuard() {
  let dirty = false;
  return {
    markDirty() { dirty = true; return dirty; },
    clear() { dirty = false; return dirty; },
    isDirty() { return dirty; },
    mayClose(confirmer) {
      if (!dirty) return true;
      // Only an explicit confirmation (or a successful create that called
      // clear()) may close a dirty dialog. Cancelling leaves the draft intact.
      if (!mayDiscardCreationDraft(true, confirmer)) return false;
      dirty = false;
      return true;
    },
  };
}
