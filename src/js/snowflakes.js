/**
 * Snowflake-id serialization for outbound gateway frames.
 *
 * A JavaScript ``Number`` cannot represent a 64-bit snowflake exactly, so a
 * numeric id put on the wire is silently rounded before the server ever sees
 * it. Outbound frames must therefore carry ids as decimal strings.
 *
 * This mirrors the server's ``stringify_snowflake_ids``
 * (plexichat/src/core/events/snowflakes.py) so client and server agree on the
 * contract. The websocket ``send`` funnel applies it to every frame, and the
 * few raw ``WebSocket.send`` sites (voice, collaboration) apply it directly.
 */

const ID_KEYS = new Set(['id']);

// JSON.parse keeps `__proto__` / `constructor` / `prototype` as ordinary own
// keys. Copying them with `out[key] = ...` into a fresh `{}` does NOT create a
// harmless own property for `__proto__`: it invokes the inherited setter and
// reparents `out` to an attacker-chosen object. The normalized frame is then
// destructured (op/d/s/t) and its payload merged into AppState, so an inherited
// `op`/`t`/`d` or `isAdmin` value can forge a gateway dispatch or escalate a
// permission without the frame ever declaring it. Keep these keys inert by
// dropping them at the copy boundary, matching stripUnsafeFrameKeys() at the
// websocket receive boundary. `constructor`/`prototype` are dropped too so a
// downstream Object.assign cannot reparent its target either.
const UNSAFE_COPY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isIdKey(key) {
  if (typeof key !== 'string' || key.length === 0) return false;
  // Every id key ends in "id"/"ids" (snake) or "Id"/"Ids" (camel), so the
  // last character alone rejects the bulk of gateway keys (content, author,
  // timestamp, ...) before any endsWith scan runs.
  const last = key.charCodeAt(key.length - 1);
  if (last === 100 /* d */) {
    return (
      ID_KEYS.has(key) ||
      key.endsWith('_id') ||
      // camelCase id keys, matching the server's is_id_field. Only the
      // capital-I forms, so plain words ending in "id"/"ids" (valid, grid)
      // still fall through.
      key.endsWith('Id')
    );
  }
  if (last === 115 /* s */) {
    return key.endsWith('_ids') || key.endsWith('Ids');
  }
  return false;
}

/**
 * Recursively convert ``id`` / ``*_id`` / ``*_ids`` / ``*Id`` / ``*Ids`` fields
 * to decimal strings.
 *
 * Non-id keys and their values (timestamps, counts, flags, SDP payloads) are
 * preserved untouched. ``null`` / ``undefined`` ids stay as they are; the
 * caller's object is never mutated.
 *
 * @param {*} value - Value to normalize.
 * @returns {*} A normalized copy.
 */
export function stringifySnowflakeIds(value) {
  // Scalars are the leaves of every frame: return before the object branches
  // so a leaf costs one comparison instead of a recursive call that
  // immediately falls through.
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stringifySnowflakeIds(item));
  }
  const out = {};
  // Object.keys allocates one flat key array; Object.entries additionally
  // allocates a [key, value] pair per property and the value is re-read below
  // anyway. Same own-enumerable order, fewer allocations per frame object.
  for (const key of Object.keys(value)) {
    if (UNSAFE_COPY_KEYS.has(key)) continue;
    const item = value[key];
    if (isIdKey(key)) {
      if (Array.isArray(item)) {
        out[key] = item.map((v) => (v == null ? v : String(v)));
      } else {
        out[key] = item == null ? item : String(item);
      }
      continue;
    }
    // Only objects need the recursive copy; primitives are assigned as-is.
    out[key] = item !== null && typeof item === 'object'
      ? stringifySnowflakeIds(item)
      : item;
  }
  return out;
}
