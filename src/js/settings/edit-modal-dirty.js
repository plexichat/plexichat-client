/**
 * Unsaved-change guard for the settings profile edit modal.
 *
 * The edit modal (#edit-modal in settings.html) is dismissed by the generic
 * [data-close] and .modal-overlay handlers in settings/forms.js. Before this
 * guard, a user who typed a new username/email/password and then clicked X,
 * Cancel or the overlay silently lost that text -- no warning, no save
 * feedback. Baselines captured when the modal opens are compared with the live
 * input values; a close is blocked unless the user confirms the discard.
 *
 * Baselines live ONLY in module memory, keyed by slot. Nothing is written to
 * localStorage, so there is no persisted state to leak across accounts. The
 * syncEditModalOwner seam (registered on window) clears them on an identity
 * change, and every point-of-use reconciles the owner too -- so a same-tab
 * switch is caught even if the shared reconciliation hook is unavailable.
 * This matches the four existing owner seams.
 *
 * @module settings/edit-modal-dirty
 */

export const DISCARD_MESSAGE = 'You have unsaved changes. Discard them?';

/** slot id -> clean value captured when the modal was opened */
const baselines = new Map();

/** Identity whose drafts the in-memory baselines currently belong to. */
let _owner;

function editModalOwner() {
  try {
    const state = globalThis.window?.AppState || globalThis.AppState;
    let id = state?.currentUser?.id;
    if (id == null || id === '') {
      id = globalThis.localStorage?.getItem('plexichat-active-user-id');
    }
    return id == null || id === '' ? 'anonymous' : String(id);
  } catch {
    return 'anonymous';
  }
}

/**
 * Reconcile on every point-of-use rather than depending on a shared boot hook:
 * a same-tab account switch is detected the next time the guard is touched,
 * and user A's typed-but-unsaved value is dropped before user B can see it.
 * Only a real owner change clears -- a same-account call keeps the draft.
 */
function reconcileOwnerIfChanged() {
  const owner = editModalOwner();
  if (owner === _owner) return owner;
  const hadOwner = _owner !== undefined;
  _owner = owner;
  if (hadOwner) clearAllBaselines();
  return owner;
}

/**
 * Remember the clean value for a modal input slot.
 * @returns {boolean} whether a baseline was captured
 */
export function captureBaseline(slotId, value) {
  reconcileOwnerIfChanged();
  if (typeof slotId !== 'string' || !slotId) return false;
  baselines.set(slotId, value == null ? '' : String(value));
  return true;
}

/**
 * True when the current value differs from the captured baseline.
 * A slot with no baseline is treated as clean.
 * @returns {boolean}
 */
export function isSlotDirty(slotId, value) {
  reconcileOwnerIfChanged();
  if (!baselines.has(slotId)) return false;
  return (value == null ? '' : String(value)) !== baselines.get(slotId);
}

/** Drop the baseline for one slot (after a save or a confirmed discard). */
export function clearBaseline(slotId) {
  return baselines.delete(slotId);
}

/** Drop every baseline (account switch / test seam). */
export function clearAllBaselines() {
  baselines.clear();
  return true;
}

/**
 * Decide whether a close may proceed. Pure so it is testable without a DOM.
 * Returns true when there are no unsaved changes or the user confirmed the
 * discard. Fails closed (false) when dirty and no confirmer is available, so
 * edits are never thrown away silently.
 *
 * @param {boolean} dirty whether any modal input has unsaved changes
 * @param {(message: string) => boolean} [confirmer] e.g. window.confirm
 * @returns {boolean}
 */
export function mayDiscard(dirty, confirmer) {
  if (!dirty) return true;
  if (typeof confirmer !== 'function') return false;
  return confirmer(DISCARD_MESSAGE) === true;
}

/**
 * Fail-closed account-switch seam, matching the four owner seams: observe the
 * owner on every call, but drop in-memory drafts only when it actually changes.
 * Registered on window so a shared reconciliation hook can drive it; the
 * point-of-use reconciliation above also covers a same-tab switch even if that
 * hook is unavailable. A new identity never inherits user A's unsaved value.
 * @returns {string} the owner whose drafts are now current
 */
export function syncEditModalOwner() {
  return reconcileOwnerIfChanged();
}
if (typeof window !== 'undefined') {
  window.syncEditModalOwner = syncEditModalOwner;
}
