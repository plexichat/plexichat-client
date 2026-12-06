/**
 * PlexiScript status-bar counters (cursor position, "N lines", "N.N KB").
 *
 * updateStatusBar() rebuilds the whole status strip with one innerHTML
 * assignment on every cursor move, edit and file switch. The "Ln X, Col Y",
 * "N lines" and "N.N KB" spans were visual-only: no role, no accessible name
 * and no live region. A sighted user saw those values change while assistive
 * tech got nothing, and a name painted once in the creation markup would drift
 * on the next rebuild. Painting the text and its status name/live semantics in
 * ONE helper means every update path announces exactly what it shows
 * (WCAG 4.1.2 / 4.1.3). Pure scalars plus one template/sync helper; no DOM
 * deep-diff.
 */

/** Coerce an untrusted count to a finite, non-negative integer. */
export function normalizeStatusCount(value) {
  var n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** Coerce an untrusted KB value to the one-decimal string actually painted. */
export function normalizeSizeKB(value) {
  var n = Number(value);
  return Number.isFinite(n) && n > 0 ? n.toFixed(1) : '0.0';
}

/** Accessible name mirroring the painted "Ln X, Col Y" readout. */
export function cursorPositionLabel(line, col) {
  return 'Line ' + normalizeStatusCount(line) + ', column ' + normalizeStatusCount(col);
}

/** Accessible name mirroring the painted "N lines" counter. */
export function lineCountLabel(lines) {
  var n = normalizeStatusCount(lines);
  return n + ' line' + (n === 1 ? '' : 's');
}

/** Accessible name mirroring the painted "N.N KB" size readout. */
export function fileSizeLabel(sizeKB) {
  return normalizeSizeKB(sizeKB) + ' KB';
}

/**
 * Paint every status-bar span from one template so the visible text and its
 * accessible name/live semantics can never drift apart. `filename` and
 * `language` must already be escaped by the caller (they are server-controlled
 * and flow into innerHTML); all counter values are normalized scalars here.
 * @returns {boolean} false when no status element was supplied
 */
export function syncStatusBarCounts(statusEl, model) {
  if (!statusEl) return false;
  var filename = model && model.filename != null ? String(model.filename) : '';
  var language = model && model.language != null ? String(model.language) : '';
  var line = normalizeStatusCount(model && model.line);
  var col = normalizeStatusCount(model && model.col);
  var lines = normalizeStatusCount(model && model.lines);
  var sizeKB = normalizeSizeKB(model && model.sizeKB);
  var cursorText = 'Ln ' + line + ', Col ' + col;
  var linesText = lines + ' line' + (lines === 1 ? '' : 's');
  var sizeText = sizeKB + ' KB';
  statusEl.innerHTML =
    '<span><i class="ph ph-file-code"></i> ' + filename + '</span>' +
    '<span><i class="ph ph-code"></i> ' + language + '</span>' +
    '<span class="ps-status-cursor" role="status" aria-live="polite" aria-label="' + cursorPositionLabel(line, col) + '"><i class="ph ph-cursor"></i> ' + cursorText + '</span>' +
    '<span class="ps-status-lines" role="status" aria-live="polite" aria-label="' + lineCountLabel(lines) + '"><i class="ph ph-text-align-left"></i> ' + linesText + '</span>' +
    '<span class="ps-status-size" role="status" aria-live="polite" aria-label="' + fileSizeLabel(sizeKB) + '"><i class="ph ph-database"></i> ' + sizeText + '</span>';
  return true;
}

export default {
  normalizeStatusCount,
  normalizeSizeKB,
  cursorPositionLabel,
  lineCountLabel,
  fileSizeLabel,
  syncStatusBarCounts,
};
