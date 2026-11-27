/**
 * PlexiScript VCS workbench staging summary ("N staged · M unstaged").
 *
 * The summary span is retained across stage/unstage toggles and commits; only
 * its textContent was rewritten, leaving a bare span with no status role,
 * live region or accessible name. Keeping the name in one helper means every
 * update path announces exactly what it paints (WCAG 4.1.2 / 4.1.3).
 * Pure scalars plus one attribute-sync helper; no DOM deep-diff.
 */

import { stagingSummary } from './staging.js';

/** Accessible name mirroring the painted "N staged · M unstaged" summary. */
export function stagingSummaryLabel(files, stagedIds) {
  return stagingSummary(files, stagedIds);
}

/**
 * Paint the summary and mirror it into the accessible name in one call.
 * @returns {boolean} false when no summary node was supplied
 */
export function syncStagingSummary(el, files, stagedIds) {
  if (!el) return false;
  const label = stagingSummaryLabel(files, stagedIds);
  el.textContent = label;
  el.setAttribute('aria-label', label);
  return true;
}
