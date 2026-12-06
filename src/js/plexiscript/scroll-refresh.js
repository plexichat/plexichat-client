// Coalesce a burst of editor scroll events into one animation-frame refresh.
// A single scroll burst used to rewrite the status bar (innerHTML) and rebuild
// the minimap viewport (layout reads + style writes) once per event, far above
// the paint rate. This helper keeps only a pending-frame handle: no DOM, no
// accumulator, so the refresh always observes the latest editor state.

export function createScrollRefresher(refresh, raf) {
  var schedule = (typeof raf === 'function')
    ? raf
    : (typeof globalThis.requestAnimationFrame === 'function'
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (cb) => setTimeout(cb, 0));
  var frame = null;
  return function scheduleScrollRefresh() {
    if (frame !== null) return;
    frame = schedule(function () {
      frame = null;
      refresh();
    });
  };
}
