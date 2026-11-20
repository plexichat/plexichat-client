// Remote PlexiScribe documents and OT ops are JSON, so `JSON.parse` keeps
// `__proto__` / `constructor` / `prototype` as ordinary *own* keys. Copying
// such an object with `Object.assign({}, source)` uses `[[Set]]`, which invokes
// the inherited `__proto__` setter and reparents the copy. Every later read of
// a "sanitized" style key then falls through to the attacker's prototype:
//
//   const evil = JSON.parse('{"__proto__":{"color":"red","alt":"x"}}');
//   Object.assign({}, evil).color  // => "red" (inherited, never allowlisted)
//
// All style/mark/option maps in the OT layer are copied through this helper so
// a peer cannot inject inherited properties into editor or diff state. It skips
// the three dangerous keys and defines each remaining key as a plain own data
// property, which cannot invoke a setter on the target.

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Copy own enumerable properties from `sources` into a fresh plain object.
 * Prototype-dangerous keys are dropped and every copy uses a data descriptor.
 * @param {...object} sources
 * @returns {object}
 */
export function safeObjectAssign(...sources) {
    const out = {};
    for (const source of sources) {
        if (!source || typeof source !== 'object') continue;
        for (const key of Object.keys(source)) {
            if (UNSAFE_KEYS.has(key)) continue;
            Object.defineProperty(out, key, {
                value: source[key],
                enumerable: true,
                configurable: true,
                writable: true,
            });
        }
    }
    return out;
}

/** Safe one-source clone used wherever `Object.assign({}, x)` used to appear. */
export function safeCloneObject(source) {
    return safeObjectAssign(source);
}
