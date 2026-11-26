/**
 * Pure arrangement helpers for the PlexiBoard whiteboard.
 *
 * Alignment, distribution, grouping, and z-order operations work on abstract
 * objects with bounds ({ x, y, w, h }). They are deliberately dependency-free
 * and deterministic so they can be unit-tested in isolation; the canvas
 * integration in whiteboard.js maps these onto live shapes/text/frames.
 */

function num(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function boundsOf(obj) {
  const x = num(obj.x, 0);
  const y = num(obj.y, 0);
  const w = Math.max(0, num(obj.w, 0));
  const h = Math.max(0, num(obj.h, 0));
  return { x, y, w, h };
}

/**
 * Compute the union bounds of a list of objects.
 * @param {Array<{x,y,w,h}>} objects
 * @returns {{x:number,y:number,w:number,h:number}|null} union bounds or null
 *   when the list is empty.
 */
export function unionBounds(objects) {
  if (!objects || objects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const o of objects) {
    const b = boundsOf(o);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

const ALIGN_MODES = new Set([
  "left",
  "center",
  "right",
  "top",
  "middle",
  "bottom",
]);

/**
 * Align a list of objects relative to the union of their bounds.
 * @param {Array} objects - mutable objects with x/y/w/h.
 * @param {string} mode - one of left|center|right|top|middle|bottom.
 * @returns {Array} the (mutated) objects, for chaining/tests.
 */
export function alignObjects(objects, mode) {
  if (!ALIGN_MODES.has(mode) || !objects || objects.length < 2) return objects;
  const u = unionBounds(objects);
  if (!u) return objects;
  for (const o of objects) {
    const b = boundsOf(o);
    if (mode === "left") o.x = u.x;
    else if (mode === "center") o.x = u.x + (u.w - b.w) / 2;
    else if (mode === "right") o.x = u.x + u.w - b.w;
    else if (mode === "top") o.y = u.y;
    else if (mode === "middle") o.y = u.y + (u.h - b.h) / 2;
    else if (mode === "bottom") o.y = u.y + u.h - b.h;
  }
  return objects;
}

const DISTRIBUTE_MODES = new Set(["horizontal", "vertical"]);

/**
 * Evenly space objects along an axis inside the union of their bounds.
 * @param {Array} objects - mutable objects with x/y/w/h.
 * @param {string} mode - "horizontal" | "vertical".
 * @returns {Array} the (mutated) objects.
 */
export function distributeObjects(objects, mode) {
  if (!DISTRIBUTE_MODES.has(mode) || !objects || objects.length < 3) return objects;
  const u = unionBounds(objects);
  if (!u) return objects;
  const sorted = objects
    .map((o, i) => ({ o, i, b: boundsOf(o) }))
    .sort((a, b) => (mode === "horizontal" ? a.b.x - b.b.x : a.b.y - b.b.y));
  const total = mode === "horizontal" ? u.w : u.h;
  const sizes = sorted.map((s) => (mode === "horizontal" ? s.b.w : s.b.h));
  const free = Math.max(0, total - sizes.reduce((a, b) => a + b, 0));
  const gap = free / (sorted.length - 1);
  let cursor = mode === "horizontal" ? u.x : u.y;
  for (const s of sorted) {
    if (mode === "horizontal") s.o.x = cursor;
    else s.o.y = cursor;
    cursor += (mode === "horizontal" ? s.b.w : s.b.h) + gap;
  }
  return objects;
}

/**
 * Translate a list of objects by a fixed delta.
 * @returns {Array} the mutated objects.
 */
export function translateObjects(objects, dx, dy) {
  if (!objects) return objects;
  for (const o of objects) {
    o.x = num(o.x, 0) + dx;
    o.y = num(o.y, 0) + dy;
  }
  return objects;
}

/**
 * Move items to the front (end) or back (start) of an ordered array.
 * @param {Array} arr
 * @param {Array<string>} ids - ids of items to reorder (matches item.id).
 * @param {string} dir - "front" | "back".
 * @returns {Array} the reordered array (new array; input untouched).
 */
export function reorderItems(arr, ids, dir) {
  if (!Array.isArray(arr)) return arr;
  const idSet = new Set((ids || []).map(String));
  const moved = arr.filter((it) => idSet.has(String(it && it.id)));
  const rest = arr.filter((it) => !idSet.has(String(it && it.id)));
  if (dir === "front") return rest.concat(moved);
  if (dir === "back") return moved.concat(rest);
  return arr.slice();
}

/**
 * Merge two bounding boxes into one (used for group bounds).
 */
export function mergeBounds(a, b) {
  if (!a) return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
  if (!b) return a;
  const minX = Math.min(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxX = Math.max(a.x + a.w, b.x + b.w);
  const maxY = Math.max(a.y + a.h, b.y + b.h);
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export { boundsOf, num };
