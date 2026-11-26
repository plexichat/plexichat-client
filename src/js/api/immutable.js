/**
 * @fileoverview Structural-sharing helpers for cached API responses and client
 * state snapshots. Every helper returns a NEW top-level container while
 * reusing untouched nested references, so an update is O(top level) instead
 * of O(whole snapshot) and callers can rely on value semantics.
 *
 * @module api/immutable
 */

/** Plain object (or null-prototype record) check — not Date/Map/Set/Array. */
export function isPlainObject(value) {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Copy only the outermost container. Nested records are shared by reference.
 * @param {*} value
 * @returns {*} detached top-level container, shared children
 */
export function shallowClone(value) {
  if (Array.isArray(value)) return value.slice();
  if (isPlainObject(value)) return { ...value };
  return value;
}

/** Return `obj` unchanged when the value is already equal (structural sharing). */
export function immutableSet(obj, key, value) {
  const base = isPlainObject(obj) ? obj : {};
  if (Object.prototype.hasOwnProperty.call(base, key) && Object.is(base[key], value)) {
    return base;
  }
  return { ...base, [key]: value };
}

export function immutableDelete(obj, key) {
  if (!isPlainObject(obj) || !Object.prototype.hasOwnProperty.call(obj, key)) return obj;
  const next = { ...obj };
  delete next[key];
  return next;
}

/**
 * Update a nested path with copy-on-write. Only containers along the path are
 * cloned; every sibling branch is shared with the input snapshot.
 * @param {*} root
 * @param {string[]|string} path
 * @param {*} updater - value, or fn(current) -> value
 */
export function immutableUpdatePath(root, path, updater) {
  const keys = Array.isArray(path) ? path : String(path).split('.');
  if (keys.length === 0) return typeof updater === 'function' ? updater(root) : updater;
  const [head, ...rest] = keys;
  const parent = isPlainObject(root) ? root : {};
  const current = parent[head];
  const nextValue = immutableUpdatePath(current, rest, updater);
  if (Object.is(current, nextValue)) return parent;
  return { ...parent, [head]: nextValue };
}

/** Append to an array by producing a new array that shares existing entries. */
export function immutableAppend(list, item) {
  const base = Array.isArray(list) ? list : [];
  return base.concat([item]);
}
