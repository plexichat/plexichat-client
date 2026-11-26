// Coalesce a burst of whiteboard stage ResizeObserver notifications into one
// animation-frame apply. Each notification used to read layout
// (getBoundingClientRect on the stage and again in resizeCanvasToDisplay) and
// rewrite the canvas backing store, including a toDataURL snapshot when the
// box changed. Observers can deliver several notifications in a row while a
// suite panel is revealed or a toolbar rewraps; defer the work so only the
// settled box is applied once per frame.

export function createStageResizeCoalescer(apply, raf, caf) {
  var schedule = (typeof raf === 'function')
    ? raf
    : (typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (cb) => setTimeout(cb, 0));
  var cancel = (typeof caf === 'function')
    ? caf
    : (typeof globalThis.cancelAnimationFrame === 'function'
      ? globalThis.cancelAnimationFrame.bind(globalThis)
      : clearTimeout);
  var frame = null;
  function run() {
    frame = null;
    apply();
  }
  function scheduleStageResize() {
    if (frame !== null) return;
    frame = schedule(run);
  }
  scheduleStageResize.cancel = function () {
    if (frame !== null) cancel(frame);
    frame = null;
  };
  return scheduleStageResize;
}
