/**
 * Message-module HTML safety helpers.
 *
 * Every markup sink under src/js/modules/messages routes its values through
 * the canonical escapers in ui/sanitize.js. Re-exporting them from one place
 * gives the message modules a single import path and makes the "escape before
 * interpolation" contract explicit (and lintable — see
 * tests/unit/message-template-escape-lint.test.mjs).
 *
 * The window.* bridges are deliberately NOT consulted here: a missing or
 * replaced bridge must never be able to turn an escaped value back into live
 * markup. The statically imported implementations are always available.
 */
import {
    escapeHtml,
    escapeAttribute,
    escapeCssSelector,
    sanitizeUrl,
    sanitizeCssColor,
} from '../../ui/sanitize.js';

export { escapeHtml, escapeAttribute, escapeCssSelector, sanitizeUrl, sanitizeCssColor };

/**
 * Assign already-escaped, module-generated markup to an element.
 *
 * Keeping the assignment behind one function gives every innerHTML sink in
 * this area the same audit point and guards against assigning
 * `undefined`/`null` when a renderer bailed out.
 *
 * @param {Element|null} element
 * @param {string} html trusted, already-escaped markup
 */
export function setSafeInnerHtml(element, html) {
    if (!element) return;
    element.innerHTML = html == null ? '' : String(html);
}
