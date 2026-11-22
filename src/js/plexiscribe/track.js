/**
 * Pure track-changes logic for PlexiScribe.
 *
 * Provides character-level diffing between two text runs, conversion of a diff
 * into HTML with <ins>/<del> markers, and accept/reject operations over both
 * the markup and a durable change log. Deliberately dependency-light so it can
 * be unit-tested in isolation (node --test): the only import is the pure,
 * canonical sanitizer from ui/sanitize.js — no window-global coupling.
 */
import { escapeHtml } from "../ui/sanitize.js";
export { escapeHtml };

/**
 * Diff two strings into a list of operations.
 * @param {string} oldText
 * @param {string} newText
 * @returns {Array<{type:'insert'|'delete'|'retain', text:string}>}
 */
export function diffText(oldText, newText) {
  const a = String(oldText == null ? "" : oldText);
  const b = String(newText == null ? "" : newText);
  if (a === b) return [{ type: "retain", text: b }];
  // LCS via DP on code points (bounded to keep worst case sane).
  const A = Array.from(a);
  const B = Array.from(b);
  const n = A.length;
  const m = B.length;
  // Guard against pathological inputs: fall back to coarse diff.
  if (n * m > 1_000_000) return coarseDiff(a, b);
  const dp = new Uint32Array((n + 1) * (m + 1));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i * (m + 1) + j] = A[i - 1] === B[j - 1]
        ? dp[(i - 1) * (m + 1) + (j - 1)] + 1
        : Math.max(dp[(i - 1) * (m + 1) + j], dp[i * (m + 1) + (j - 1)]);
    }
  }
  const ops = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && A[i - 1] === B[j - 1]) {
      ops.push({ type: "retain", text: A[i - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i * (m + 1) + j - 1] >= dp[(i - 1) * (m + 1) + j])) {
      ops.push({ type: "insert", text: B[j - 1] });
      j--;
    } else {
      ops.push({ type: "delete", text: A[i - 1] });
      i--;
    }
  }
  ops.reverse();
  return coalesce(ops);
}

// Cheap fallback for very large inputs: treat the common prefix/suffix as
// retained and everything in between as delete+insert.
function coarseDiff(a, b) {
  let start = 0;
  const A = Array.from(a);
  const B = Array.from(b);
  while (start < A.length && start < B.length && A[start] === B[start]) start++;
  let endA = A.length - 1;
  let endB = B.length - 1;
  while (endA >= start && endB >= start && A[endA] === B[endB]) {
    endA--;
    endB--;
  }
  const ops = [];
  if (start > 0) ops.push({ type: "retain", text: A.slice(0, start).join("") });
  const deleted = A.slice(start, endA + 1).join("");
  const inserted = B.slice(start, endB + 1).join("");
  if (deleted) ops.push({ type: "delete", text: deleted });
  if (inserted) ops.push({ type: "insert", text: inserted });
  const tail = A.slice(endA + 1).join("");
  if (tail) ops.push({ type: "retain", text: tail });
  return coalesce(ops);
}

function coalesce(ops) {
  const out = [];
  for (const op of ops) {
    const prev = out[out.length - 1];
    if (prev && prev.type === op.type) prev.text += op.text;
    else out.push({ type: op.type, text: op.text });
  }
  return out;
}

/**
 * Escape text for safe insertion into HTML.
 *
 * Canonical, quote-safe implementation from ui/sanitize.js (escapes &, <, >,
 * ", and ') — re-exported for backwards compatibility. The previous local
 * copy escaped quotes inconsistently with the rest of the app and
 * renderTrackedHtml inconsistently used the window-global escapeHtml, which
 * does not exist under bare Node (breaking unit tests) and depended on
 * ui/index.js having run first at app runtime.
 */

/**
 * Render plain text with track-change markers applied.
 * @param {string} text - the ORIGINAL text.
 * @param {Array} ops - ops from diffText(oldText, newText).
 * @param {string} author
 * @returns {string} HTML with <ins>/<del> markers.
 */
export function renderTrackedHtml(text, ops, author) {
  const src = Array.from(String(text == null ? "" : text));
  let srcIdx = 0;
  const out = [];
  for (const op of ops || []) {
    if (op.type === "retain") {
      out.push(escapeHtml(src.slice(srcIdx, srcIdx + op.text.length).join("")));
      srcIdx += op.text.length;
    } else if (op.type === "insert") {
      out.push('<ins data-tc-author="' + escapeHtml(author || "unknown") + '">' + escapeHtml(op.text) + "</ins>");
    } else if (op.type === "delete") {
      out.push('<del data-tc-author="' + escapeHtml(author || "unknown") + '">' + escapeHtml(op.text) + "</del>");
      srcIdx += op.text.length;
    }
  }
  return out.join("");
}

/**
 * Accept all changes: keep inserted text, drop deleted text, and strip the
 * ins/del markers entirely. The markers themselves carry the inserted/deleted
 * content, so no external change log is required.
 * @param {string} html
 * @returns {string}
 */
export function acceptAll(html) {
  return String(html == null ? "" : html)
    .replace(/<ins\b[^>]*>([\s\S]*?)<\/ins>/gi, "$1")
    .replace(/<del\b[^>]*>([\s\S]*?)<\/del>/gi, "");
}

/**
 * Reject all changes: remove inserted text and restore deleted text by
 * unwrapping the del markers. Symmetric with acceptAll.
 * @param {string} html
 * @returns {string}
 */
export function rejectAll(html) {
  return String(html == null ? "" : html)
    .replace(/<ins\b[^>]*>([\s\S]*?)<\/ins>/gi, "")
    .replace(/<del\b[^>]*>([\s\S]*?)<\/del>/gi, "$1");
}

/**
 * Build a durable change record from a diff, for the change log / accept-all /
 * reject-all flows.
 * @param {Array} ops
 * @param {string} author
 * @param {number} ts
 * @returns {Array<{type:'insert'|'delete', text:string, author:string, ts:number}>}
 */
export function toChangeRecords(ops, author, ts) {
  return (ops || [])
    .filter((op) => op.type === "insert" || op.type === "delete")
    .map((op) => ({ type: op.type, text: op.text, author: author || "unknown", ts: ts || Date.now() }));
}


/**
 * List `<ins>`/`<del>` markers in document order with author metadata.
 * @param {string} html
 * @returns {Array<{type:'insert'|'delete', text:string, author:string, start:number, end:number}>}
 */
export function listChanges(html) {
  const out = [];
  const re = /<(ins|del)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let match;
  while ((match = re.exec(String(html == null ? '' : html))) !== null) {
    const author = /data-tc-author="([^"]*)"/i.exec(match[2]);
    const text = String(match[3] || '').replace(/<[^>]*>/g, '');
    out.push({
      type: match[1].toLowerCase() === 'ins' ? 'insert' : 'delete',
      text,
      author: author ? author[1] : 'unknown',
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return out;
}

/**
 * Accept or reject a single tracked change by its index in document order.
 * Accepting an insertion keeps its text; accepting a deletion drops it, and
 * rejecting does the inverse. All other markers are left untouched.
 * @param {string} html
 * @param {number} index
 * @param {boolean} accept
 * @returns {string}
 */
export function resolveChangeAt(html, index, accept) {
  let seen = 0;
  return String(html == null ? '' : html).replace(
    /<(ins|del)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (full, tag, inner) => {
      if (seen++ !== index) return full;
      const insertion = String(tag).toLowerCase() === 'ins';
      if (accept) return insertion ? inner : '';
      return insertion ? '' : inner;
    }
  );
}
