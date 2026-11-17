/**
 * Shared gate for the popups that must start as `about:blank` and are then
 * populated with `document.write()` (print / export flows).
 *
 * `window.open('', '_blank')` leaves the new document with a live
 * `window.opener` handle on the app. Print documents are built from shared
 * artifact content, so a crafted document can carry
 * `<a target="_opener" href="https://attacker.example">` and, once clicked in
 * the preview, navigate the *app* tab to a lookalike login page. The
 * `noopener` window feature cannot be used here: browsers return `null` for
 * such popups, which would break the `document.write()` / `print()` calls. We
 * therefore sever `opener` explicitly on the returned handle instead.
 *
 * Before opening, the host document's origin is checked with the shared
 * url-safety gate, so a popup is never minted from a non-http(s) document
 * (`file:`, `javascript:`, `data:`, `about:blank`, ...).
 */
import { isSafeSameOriginUrl } from '../api/url-safety.js';

/**
 * Open a same-origin blank print popup with no usable `window.opener`.
 * @param {object|null} [win] injectable window (for tests)
 * @returns {object|null} the popup handle, or null when it could not be opened
 */
export function openSafePrintWindow(win = null) {
  const browser = win || (typeof window !== 'undefined' ? window : null);
  if (!browser || typeof browser.open !== 'function') return null;

  const href = browser.location?.href;
  if (!isSafeSameOriginUrl('/', { base: typeof href === 'string' ? href : '' })) {
    return null;
  }

  const popup = browser.open('', '_blank', '');
  if (!popup) return null;
  // `noopener` as a window feature makes open() return null; sever it here
  // instead so the handle stays usable for document.write()/print().
  try { popup.opener = null; } catch { /* handle may be cross-origin */ }
  return popup;
}
