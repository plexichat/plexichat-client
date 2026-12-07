/**
 * Keyboard parity for the shared Artifact Panel resize handle.
 *
 * The floating panel shell exposes a `role="separator"` grip that used to be
 * wired to `mousedown` only, leaving keyboard users unable to resize it. These
 * pure helpers give the grip a tab stop, arrow-key deltas and the exact same
 * clamped size math the pointer path uses. No DOM deep-diff required.
 */
export const MIN_PANEL_WIDTH = 320;
export const MIN_PANEL_HEIGHT = 200;
export const RESIZE_KEY_STEP = 16;

function finite(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp a candidate size exactly like the pointer drag path. */
export function resizeFromDelta(width, height, dw, dh) {
  return {
    width: Math.max(MIN_PANEL_WIDTH, finite(width, MIN_PANEL_WIDTH) + finite(dw, 0)),
    height: Math.max(MIN_PANEL_HEIGHT, finite(height, MIN_PANEL_HEIGHT) + finite(dh, 0)),
  };
}

/** Arrow key -> width/height delta, or null when the key is unrelated. */
export function resizeDeltaFromKey(key, shift = false, step = RESIZE_KEY_STEP) {
  const inc = Math.max(1, finite(step, RESIZE_KEY_STEP)) * (shift ? 4 : 1);
  switch (key) {
    case 'ArrowRight': return { dw: inc, dh: 0 };
    case 'ArrowLeft': return { dw: -inc, dh: 0 };
    case 'ArrowDown': return { dw: 0, dh: inc };
    case 'ArrowUp': return { dw: 0, dh: -inc };
    default: return null;
  }
}

/** Current inline px size, falling back to a measured rect then the minima. */
export function panelSize(panel, rect) {
  const inlineW = parseFloat(panel && panel.style && panel.style.width);
  const inlineH = parseFloat(panel && panel.style && panel.style.height);
  const rectW = Number(rect && rect.width);
  const rectH = Number(rect && rect.height);
  return {
    width: Number.isFinite(inlineW) ? inlineW
      : (Number.isFinite(rectW) && rectW > 0 ? rectW : MIN_PANEL_WIDTH),
    height: Number.isFinite(inlineH) ? inlineH
      : (Number.isFinite(rectH) && rectH > 0 ? rectH : MIN_PANEL_HEIGHT),
  };
}

/** Give the separator a tab stop, value semantics and an arrow-key hint. */
export function labelResizeHandle(handle, { width, height } = {}) {
  const w = finite(width, MIN_PANEL_WIDTH);
  const h = finite(height, MIN_PANEL_HEIGHT);
  const attrs = {
    tabindex: '0',
    'aria-valuemin': String(MIN_PANEL_WIDTH),
    'aria-valuenow': String(w),
    'aria-valuetext': Math.round(w) + ' by ' + Math.round(h) + ' pixels',
    title: 'Resize artifact panel — drag or use arrow keys (Shift for larger steps)',
  };
  if (handle && typeof handle.setAttribute === 'function') {
    handle.tabIndex = 0;
    Object.keys(attrs).forEach((name) => handle.setAttribute(name, attrs[name]));
  }
  return attrs;
}
