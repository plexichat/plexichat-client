/**
 * Editable-target guard for global keyboard shortcuts.
 *
 * A document-level shortcut must not run when the key event originated in a
 * text field or a contenteditable region: the browser (or the focused control)
 * owns those keys there, and opening a modal would move focus and discard
 * in-progress text. Kept dependency-free and DOM-free so it is unit-testable
 * with plain objects.
 */

/**
 * @param {unknown} target event target
 * @returns {boolean} true when the target is a text-entry control or an
 *   editable region
 */
export function isEditableTarget(target) {
  if (!target) return false;

  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable === true) return true;

  // `contenteditable=""` and `contenteditable="plaintext-only"` are also
  // spec-true; read the attribute directly so the guard works on targets that
  // do not expose isContentEditable.
  if (typeof target.getAttribute !== 'function') return false;
  const raw = target.getAttribute('contenteditable');
  if (raw === null || raw === undefined) return false;
  const editable = String(raw).toLowerCase();
  return editable === 'true' || editable === '' || editable === 'plaintext-only';
}
