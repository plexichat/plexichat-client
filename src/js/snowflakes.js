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

export function isIdKey(key) {
  return (
    typeof key === 'string' &&
    (ID_KEYS.has(key) ||
      key.endsWith('_id') ||
      key.endsWith('_ids') ||
      // camelCase id keys, matching the server's is_id_field. Only the
      // capital-I forms, so plain words ending in "id"/"ids" (valid, grid)
      // still fall through.
      key.endsWith('Id') ||
      key.endsWith('Ids'))
  );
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
  if (Array.isArray(value)) {
    return value.map((item) => stringifySnowflakeIds(item));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (isIdKey(key)) {
        if (Array.isArray(item)) {
          out[key] = item.map((v) => (v == null ? v : String(v)));
        } else {
          out[key] = item == null ? item : String(item);
        }
      } else {
        out[key] = stringifySnowflakeIds(item);
      }
    }
    return out;
  }
  return value;
}
