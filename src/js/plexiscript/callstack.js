/**
 * Pure call-stack and step-control helpers for the PlexiScript debug
 * workbench. Frames are `{ name, line, depth? }` objects produced by the
 * instrumented debug worker.
 */

/** Step modes shared with the worker's control block. */
export var STEP_MODE = Object.freeze({ RESUME: 0, INTO: 1, OVER: 2, OUT: 3 });

/** Normalise a frame, dropping malformed entries. */
export function normalizeFrame(frame) {
  if (!frame || typeof frame !== 'object') return null;
  var line = Number(frame.line);
  if (!Number.isFinite(line) || line < 1) return null;
  return {
    name: String(frame.name || '(anonymous)').slice(0, 120),
    line: Math.floor(line),
    depth: Number.isFinite(Number(frame.depth)) ? Number(frame.depth) : 0,
  };
}

/** Sanitize a stack array, keeping original (innermost-first) order. */
export function normalizeStack(stack) {
  return (Array.isArray(stack) ? stack : [])
    .map(normalizeFrame)
    .filter(function (f) { return f !== null; });
}

/** Display string for a single frame. */
export function formatFrame(frame) {
  var f = normalizeFrame(frame);
  if (!f) return '';
  return f.name + '() : line ' + f.line;
}

/** Frames ordered for display (outermost first). */
export function framesForDisplay(stack) {
  return normalizeStack(stack).slice().reverse();
}

/** Innermost frame (the worker emits stacks innermost-first), or null. */
export function topFrame(stack) {
  var list = normalizeStack(stack);
  return list.length ? list[0] : null;
}

/** Frame at a display index (0 = outermost). */
export function frameAtDisplayIndex(stack, index) {
  var frames = framesForDisplay(stack);
  var i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= frames.length) return null;
  return frames[i];
}

/** Number of valid frames. */
export function stackDepth(stack) {
  return normalizeStack(stack).length;
}

/** Result of selecting a frame: the line the source view should highlight. */
export function selectFrame(stack, index) {
  var frame = frameAtDisplayIndex(stack, index);
  return {
    frame: frame,
    line: frame ? frame.line : null,
    label: frame ? formatFrame(frame) : '',
  };
}

/** True when step/resume controls are actionable for the given debug state. */
export function canStep(debugState) {
  return !!(debugState && debugState.paused && debugState.workerReady !== false);
}

/** Human label for a step mode. */
export function stepLabel(mode) {
  switch (Number(mode)) {
    case STEP_MODE.RESUME: return 'Resume';
    case STEP_MODE.INTO: return 'Step into';
    case STEP_MODE.OVER: return 'Step over';
    case STEP_MODE.OUT: return 'Step out';
    default: return 'Step';
  }
}

/**
 * Apply a step request to the paused debug state. Returns the new control
 * values to hand to the worker plus a terminal line describing the action.
 */
export function applyStep(debugState, mode) {
  var m = Number(mode);
  if (!canStep(debugState)) return null;
  return {
    mode: m,
    depth: Number(debugState.depth) || 0,
    paused: false,
    log: stepLabel(m),
  };
}

export default {
  STEP_MODE,
  normalizeFrame,
  normalizeStack,
  formatFrame,
  framesForDisplay,
  topFrame,
  frameAtDisplayIndex,
  stackDepth,
  selectFrame,
  canStep,
  stepLabel,
  applyStep,
};
