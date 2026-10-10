/**
 * Pure mail-merge logic for PlexiScribe.
 *
 * Parses a CSV/JSON data source into rows, extracts {{Field}} tokens from a
 * document, and substitutes one row at a time. Dependency-free so it can be
 * unit-tested in isolation.
 */

const FIELD_RE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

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
  const re = new RegExp(FIELD_RE.source, "g");
  let m;
  while ((m = re.exec(String(text == null ? "" : text))) !== null) {
    if (out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

/**
 * Substitute a single record into a document body, replacing {{Field}} tokens.
 * Unknown fields become an empty string.
 * @param {string} body
 * @param {Object} record
 * @returns {string}
 */
export function applyRecord(body, record) {
  const rec = record || {};
  return String(body == null ? "" : body).replace(FIELD_RE, function (_m, name) {
    const val = rec[name];
    return val == null ? "" : String(val);
  });
}

/**
 * Build a preview of every merged document (one per row) bounded to a max.
 * @param {string} body
 * @param {Array<Object>} rows
 * @param {number} maxRows
 * @returns {Array<string>}
 */
export function mergeAll(body, rows, maxRows) {
  const limit = Number.isFinite(maxRows) ? Math.max(1, maxRows) : 100;
  return (rows || []).slice(0, limit).map((r) => applyRecord(body, r));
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
