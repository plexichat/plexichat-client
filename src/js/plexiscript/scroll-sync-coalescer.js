// Coalesce a burst of split-view scroll events into one animation-frame mirror.
// Each scroll used to read layout (scrollTop / scrollHeight / clientHeight on
// both panes) and write the target's scrollTop once per event, far above the
// paint rate. This helper keeps only the latest call's arguments and a single
// pending frame handle, so the mirror always observes the newest scroll state.

export function createScrollSyncCoalescer(mirror, raf) {
  var schedule = (typeof raf === 'function')
    ? raf
    : (typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (cb) => setTimeout(cb, 0));
  var frame = null;
  var pending = null;
  function run() {
    frame = null;
    var args = pending;
    pending = null;
    if (args) mirror.apply(null, args);
  }
  function scheduleMirror() {
    pending = Array.prototype.slice.call(arguments);
    if (frame !== null) return;
    frame = schedule(run);
  }
  scheduleMirror.cancel = function () {
    if (frame !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(frame);
    }
    frame = null;
    pending = null;
  };
  return scheduleMirror;
}
