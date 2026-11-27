/**
 * Pure mail-merge logic for PlexiScribe.
 *
 * Parses a CSV/JSON data source into rows, extracts {{Field}} tokens from a
 * document, and substitutes one row at a time. Dependency-free so it can be
 * unit-tested in isolation.
 */

// Mail-merge data (CSV/JSON pasted by the user, or loaded from a shared source)
// is untrusted. The "apply" path substitutes into `editor.innerHTML`, so a
// record value carrying markup (e.g. `<img src=x onerror=...>`) used to become
// a LIVE element in the document — and, once that document is saved, stored
// XSS for everyone who opens it. Use the immutable static escaper, not the
// clobberable `window.escapeHtml` bridge.
import { escapeHtml } from '../ui/sanitize.js';

const FIELD_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

// extractFields() runs on every mail-merge preview render -- twice per render
// (once directly, once again inside missingFields()). The exec() loop needs its
// own lastIndex cursor, so the old code compiled a brand-new global RegExp on
// every call. Build that scanner lazily once and share it; lastIndex is reset
// on every access so one call's scan can never leak into the next. FIELD_RE
// itself stays untouched for applyRecord()'s String.replace() path.
let _fieldScannerRegex = null;
export const mergeFieldRegexStats = { builds: 0 };

export function getMergeFieldRegex() {
  if (_fieldScannerRegex === null) {
    _fieldScannerRegex = new RegExp(FIELD_RE.source, "g");
    mergeFieldRegexStats.builds += 1;
  }
  _fieldScannerRegex.lastIndex = 0;
  return _fieldScannerRegex;
}

/** Diagnostics/maintenance seam: drop the shared scanner and reset its counter. */
export function clearMergeFieldRegex() {
  _fieldScannerRegex = null;
  mergeFieldRegexStats.builds = 0;
}

/**
 * Parse a CSV string into an array of row objects (first row = headers).
 * Handles quoted fields, embedded commas, and embedded newlines.
 * @param {string} csv
 * @returns {Array<Object>}
 */
export function parseCsv(csv) {
  const text = String(csv == null ? "" : csv);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = r[idx] != null ? r[idx] : "";
    });
    return obj;
  });
}

/**
 * Parse a JSON data source (array of objects, or an object with a "rows"/"data"
 * array, or a single object).
 * @param {string} json
 * @returns {Array<Object>}
 */
export function parseJson(json) {
  const text = String(json == null ? "" : json).trim();
  if (!text) return [];
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null; // signal invalid JSON
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.rows)) return parsed.rows;
    if (Array.isArray(parsed.data)) return parsed.data;
    return [parsed];
  }
  return [];
}

/**
 * Extract the distinct merge-field names used in a document body.
 * @param {string} text
 * @returns {Array<string>}
 */
export function extractFields(text) {
  const out = [];
  const re = getMergeFieldRegex();
  let m;
  while ((m = re.exec(String(text == null ? "" : text))) !== null) {
    if (out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

/**
 * Substitute a single record into a document body, replacing {{Field}} tokens.
 * Unknown/inherited fields become an empty string.
 *
 * Substituted values are HTML-escaped by default (FAIL CLOSED): the HTML mail-
 * merge "apply" path injects the result into `editor.innerHTML`, so an
 * unescaped field value such as `<img onerror=...>` is a stored-XSS vector.
 * Callers that render the result as inert text (the plain-text preview, which
 * appends via `document.createTextNode`) can opt out with
 * `{ escapeValues: false }`.
 *
 * @param {string} body
 * @param {Object} record
 * @param {{escapeValues?: boolean}} [options]
 * @returns {string}
 */
export function applyRecord(body, record, options) {
  const rec = record || {};
  const escapeValues = !options || options.escapeValues !== false;
  return String(body == null ? "" : body).replace(FIELD_RE, function (_m, name) {
    // Own-property only: a field named `__proto__`, `constructor` or `toString`
    // must never resolve to an inherited value (prototype pollution / injected
    // "[object Object]" or function source).
    if (!Object.prototype.hasOwnProperty.call(rec, name)) return "";
    const val = rec[name];
    const text = val == null ? "" : String(val);
    return escapeValues ? escapeHtml(text) : text;
  });
}

/**
 * Build a preview of every merged document (one per row) bounded to a max.
 * @param {string} body
 * @param {Array<Object>} rows
 * @param {number} maxRows
 * @param {{escapeValues?: boolean}} [options]
 * @returns {Array<string>}
 */
export function mergeAll(body, rows, maxRows, options) {
  const limit = Number.isFinite(maxRows) ? Math.max(1, maxRows) : 100;
  return (rows || []).slice(0, limit).map((r) => applyRecord(body, r, options));
}

/**
 * Validate that every field used in the body exists in the header of the rows
 * (first row). Returns missing fields.
 * @param {string} body
 * @param {Array<Object>} rows
 * @returns {Array<string>}
 */
export function missingFields(body, rows) {
  const fields = extractFields(body);
  if (fields.length === 0 || !rows || rows.length === 0) return [];
  const header = Object.keys(rows[0] || {});
  return fields.filter((f) => header.indexOf(f) === -1);
}
