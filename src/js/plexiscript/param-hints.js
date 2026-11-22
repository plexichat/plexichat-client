/**
 * Pure parameter-hint parsing for PlexiScript IntelliSense.
 *
 * Given a document and a cursor offset, find the enclosing call expression,
 * the active argument index and render signature help with that parameter
 * highlighted. DOM-free and independent of CodeMirror.
 */

/**
 * Find the innermost unclosed call before `offset`.
 * @returns {{callee:string, open:number, close:number|null, argIndex:number, partial:string}|null}
 */
export function findCallSite(text, offset) {
  var src = String(text == null ? '' : text);
  var pos = Math.max(0, Math.min(src.length, Number(offset) || 0));
  var stack = [];
  var quote = null;

  for (var i = 0; i < pos; i++) {
    var ch = src[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
    if (ch === '(') {
      stack.push(i);
    } else if (ch === ')') {
      if (stack.length) stack.pop();
    }
  }
  if (!stack.length) return null;

  var open = stack[stack.length - 1];
  // Walk back over the callee identifier (support dotted names).
  var start = open;
  while (start > 0 && /[\w$.]/.test(src[start - 1])) start -= 1;
  var callee = src.slice(start, open).replace(/^\./, '');

  // Count top-level commas between the open paren and the cursor.
  var depth = 0;
  var argIndex = 0;
  var argStart = open + 1;
  for (var j = open + 1; j < pos; j++) {
    var c = src[j];
    if (c === '(' || c === '[' || c === '{') { depth += 1; continue; }
    if (c === ')' || c === ']' || c === '}') { depth -= 1; continue; }
    if (c === ',' && depth === 0) {
      argIndex += 1;
      argStart = j + 1;
    }
  }
  var partial = src.slice(argStart, pos).trim();
  return { callee: callee, open: open, close: null, argIndex: argIndex, partial: partial };
}

/** True when the cursor is inside a call's argument list. */
export function isInCall(text, offset) {
  return findCallSite(text, offset) !== null;
}

/**
 * Merge a signature-help object (from docs.js) with the active argument index
 * into a view model for the popup.
 */
export function renderSignature(signatureHelp, argIndex) {
  if (!signatureHelp) return null;
  var params = (signatureHelp.parameters || []).map(function (label, index) {
    return { label: label, active: index === argIndex };
  });
  return {
    label: signatureHelp.label,
    doc: signatureHelp.doc || '',
    example: signatureHelp.example || '',
    params: params,
    activeIndex: Math.min(Math.max(0, Number(argIndex) || 0), Math.max(0, params.length - 1)),
  };
}

/** Plain-text label with the active parameter wrapped in square brackets. */
export function formatSignatureLine(view) {
  if (!view) return '';
  if (!view.params.length) return view.label;
  var active = view.params[view.activeIndex];
  if (!active) return view.label;
  return view.label + '  \u2014  ' + active.label;
}

export default { findCallSite, isInCall, renderSignature, formatSignatureLine };
