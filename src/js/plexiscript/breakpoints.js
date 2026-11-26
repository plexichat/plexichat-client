/**
 * Pure gutter-breakpoint model for the PlexiScript debug workbench.
 *
 * Line numbers are 1-based. Every function returns new data and never mutates
 * its input, so gutter rendering and click-to-toggle can be unit tested.
 */

/** Normalise a possibly-foreign line value to a positive integer. */
export function normalizeLine(value) {
  var n = Number(value);
  if (!Number.isFinite(n)) return null;
  n = Math.floor(n);
  return n >= 1 ? n : null;
}

/** True when `line` carries a breakpoint. */
export function hasBreakpoint(lines, line) {
  var n = normalizeLine(line);
  if (n === null) return false;
  return (Array.isArray(lines) ? lines : []).indexOf(n) !== -1;
}

/** Add a breakpoint, keeping the list unique and ascending. */
export function addBreakpoint(lines, line) {
  var n = normalizeLine(line);
  var list = (Array.isArray(lines) ? lines : []).filter(function (x) { return normalizeLine(x) !== null; });
  if (n === null || list.indexOf(n) !== -1) return list.slice().sort(function (a, b) { return a - b; });
  return list.concat([n]).sort(function (a, b) { return a - b; });
}

/** Remove a breakpoint. */
export function removeBreakpoint(lines, line) {
  var n = normalizeLine(line);
  return (Array.isArray(lines) ? lines : []).filter(function (x) { return normalizeLine(x) !== n; });
}

/** Toggle a breakpoint and report whether it was added. */
export function toggleBreakpoint(lines, line) {
  var added = !hasBreakpoint(lines, line);
  return {
    lines: added ? addBreakpoint(lines, line) : removeBreakpoint(lines, line),
    added: added,
  };
}

/** Sorted copy of the breakpoint list. */
export function sortedBreakpoints(lines) {
  var seen = Object.create(null);
  return (Array.isArray(lines) ? lines : [])
    .map(normalizeLine)
    .filter(function (x) { return x !== null; })
    .filter(function (x) {
      if (seen[x]) return false;
      seen[x] = true;
      return true;
    })
    .sort(function (a, b) { return a - b; });
}

/** Human summary used by the status chip and workbench header. */
export function breakpointSummary(lines) {
  var n = sortedBreakpoints(lines).length;
  return n + (n === 1 ? ' breakpoint' : ' breakpoints');
}

/** Glyph drawn in the gutter for a given line. */
export function breakpointGlyph(lines, line) {
  return hasBreakpoint(lines, line) ? '\u25cf' : '';
}

/**
 * Build the rows for a rendered gutter. Each row knows whether it is a
 * breakpoint and whether it is the currently paused line so the UI can apply
 * classes without re-deriving state in the DOM layer.
 */
export function gutterRows(lineCount, lines, currentLine) {
  var count = Math.max(0, Math.floor(Number(lineCount) || 0));
  var current = normalizeLine(currentLine);
  var rows = [];
  for (var line = 1; line <= count; line++) {
    rows.push({
      line: line,
      breakpoint: hasBreakpoint(lines, line),
      current: line === current,
      glyph: breakpointGlyph(lines, line),
    });
  }
  return rows;
}

/**
 * Map a pointer offset (relative to the gutter's scrolled content) to a 1-based
 * line number. Used for click-to-toggle in the gutter overlay.
 */
export function lineFromGutterOffset(offsetY, lineHeight, topPadding) {
  var h = Number(lineHeight) > 0 ? Number(lineHeight) : 20;
  var pad = Number(topPadding) || 0;
  return Math.max(1, Math.floor(((Number(offsetY) || 0) - pad) / h) + 1);
}

/**
 * Nearest breakpoint in `direction` from `from` (exclusive), wrapping at the
 * ends. Returns null when there is no breakpoint to move to.
 */
export function nextBreakpoint(lines, from, direction) {
  var list = sortedBreakpoints(lines);
  if (!list.length) return null;
  var current = normalizeLine(from) || 0;
  if (direction < 0) {
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] < current) return list[i];
    }
    return list[list.length - 1];
  }
  for (var j = 0; j < list.length; j++) {
    if (list[j] > current) return list[j];
  }
  return list[0];
}

export default {
  normalizeLine,
  hasBreakpoint,
  addBreakpoint,
  removeBreakpoint,
  toggleBreakpoint,
  sortedBreakpoints,
  breakpointSummary,
  breakpointGlyph,
  gutterRows,
  lineFromGutterOffset,
  nextBreakpoint,
};
