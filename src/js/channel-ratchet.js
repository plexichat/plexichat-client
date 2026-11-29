/**
 * PlexiRatchet — server-managed channel ratchet for Plexichat.
 *
 * The server hands out the active ratchet interval for each channel
 * via GET /api/channels/{id}/ratchet. PlexiRatchet caches those
 * intervals in memory (and in IndexedDB) and uses Web Crypto
 * HKDF-SHA256 + AES-256-GCM to encrypt and decrypt message
 * content. The same primitives are used on the server, so a round
 * trip is symmetric.
 *
 * Wire format expected from the server:
 *   ENC:3:{interval_id}:{base64(nonce || ciphertext_with_tag)}
 *
 * Per-message key:
 *   HKDF-SHA256(
 *     ikm  = start_key,
 *     salt = str(interval_id).encode(),
 *     info = nonce || str(message_id).encode() || context_tag,
 *     length = 32,
 *   )
 *
 * AAD for AES-GCM:
 *   "ENC:3:" + str(interval_id)
 */

const WIRE_PREFIX = "ENC:3:";
const CONTEXT_TAG = "plexichat.channel-message.v3";
const NONCE_BYTES = 12;
const KEY_BYTES = 32;

// The first-hit interval mirror (`PlexiRatchet._intervals`) is keyed only by
// channel id and is consulted before the identity-scoped backing cache in
// state/ratchet.js. That backing cache is LRU-capped, but without a bound here
// the mirror still grows for the lifetime of the tab as the user reads more
// channels (or a hostile server streams ids). Keep both caches at the same
// bound with the same policy: a hit refreshes recency, the oldest key is
// evicted at the cap, and an evicted interval is simply refetched.
const RATCHET_MIRROR_CAP = 256;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Convert a string or ArrayBuffer view to a Uint8Array.
 * @param {string|ArrayBuffer|Uint8Array} value
 * @returns {Uint8Array}
 */
function toBytes(value) {
  if (typeof value === "string") {
    return encoder.encode(value);
  }
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  throw new TypeError("expected string, ArrayBuffer, or Uint8Array");
}

/**
 * Concatenate multiple Uint8Array chunks.
 * @param {...Uint8Array} parts
 * @returns {Uint8Array}
 */
function concat(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

/**
 * Constant-time string equality check.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function constantTimeEqual(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Canonical decimal id: optional zero, or a non-zero digit run with no
// leading zeros. This is exactly what the server emits via str(int(id)).
const DECIMAL_ID_RE = /^(0|[1-9][0-9]*)$/;

/**
 * Normalize a snowflake id to its exact decimal string.
 *
 * 64-bit snowflakes exceed ``Number.MAX_SAFE_INTEGER``, so a JS number
 * silently rounds and the derived HKDF salt / AAD no longer matches the
 * server. Accept strings and BigInt; reject an unsafe number loudly rather
 * than producing a key that can never be decrypted.
 * @param {string|number|bigint} value
 * @param {string} name
 * @returns {string}
 */
function idToDecimalString(value, name) {
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(
        name +
          " must be passed as a string or BigInt; a JavaScript number cannot represent a 64-bit id exactly",
      );
    }
    return String(value);
  }
  return String(value);
}

/**
 * Base64 helpers. The decrypt path accepts both standard and
 * URL-safe alphabets; the encrypt path always emits standard.
 */
function bytesToBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const normalized = b64.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

class PlexiRatchet {
  /**
   * @param {object} options
   * @param {object} options.api — api module exposing getChannelRatchet()
   * @param {object} [options.cache] — optional cache plugin with get/set/has
   */
  constructor(options = {}) {
    if (!options || !options.api) {
      throw new Error("PlexiRatchet requires options.api");
    }
    this.api = options.api;
    this.cache = options.cache || null;
    this._intervals = new Map();
  }

  /**
   * Store an interval in the bounded first-hit mirror, promoting it to the
   * most-recently-used end. The mirror is a fast path only: evicting an entry
   * just means the next lookup falls through to the scoped backing cache or
   * the network, never that decryption correctness changes.
   * @param {string} key
   * @param {object} interval
   * @returns {object} the stored interval
   */
  _rememberInterval(key, interval) {
    if (this._intervals.has(key)) this._intervals.delete(key);
    this._intervals.set(key, interval);
    while (this._intervals.size > RATCHET_MIRROR_CAP) {
      const oldest = this._intervals.keys().next();
      if (oldest.done) break;
      this._intervals.delete(oldest.value);
    }
    return interval;
  }

  /**
   * Return the active interval for a channel, fetching from the
   * server if not cached.
   * @param {string|number} channelId
   * @returns {Promise<object|null>}
   */
  async getActiveInterval(channelId) {
    const key = String(channelId);
    if (this._intervals.has(key)) {
      // Promote on hit so a busy channel is not evicted as a cold one.
      return this._rememberInterval(key, this._intervals.get(key));
    }
    if (this.cache && typeof this.cache.get === "function") {
      const cached = await this.cache.get(key);
      if (cached) {
        this._rememberInterval(key, cached);
        return cached;
      }
    }
    let snapshot;
    try {
      snapshot = await this.api.getChannelRatchet(key);
    } catch {
      snapshot = null;
    }
    if (snapshot && snapshot.interval) {
      this._rememberInterval(key, snapshot.interval);
      if (this.cache && typeof this.cache.set === "function") {
        try {
          await this.cache.set(key, snapshot.interval);
        } catch (err) {
          void err;
        }
      }
      return snapshot.interval;
    }
    return null;
  }

  /**
   * Invalidate the cached interval for a channel. Called when a
   * ratchet_update websocket event is received.
   * @param {string|number} channelId
   */
  invalidate(channelId) {
    const key = String(channelId);
    this._intervals.delete(key);
    if (this.cache && typeof this.cache.delete === "function") {
      try {
        this.cache.delete(key);
      } catch (err) {
        void err;
      }
    }
  }

  /**
   * Drop every interval held only in this instance's in-memory map.
   *
   * The backing `cache` adapter is scoped to the signed-in identity
   * (state/ratchet.js), but this mirror is keyed only by channel id and is
   * consulted first in getActiveInterval(). On a same-tab account switch the
   * old account's intervals would otherwise be served straight from memory —
   * including when the new account's refresh is denied — so the account-switch
   * seam calls this to clear the mirror. The scoped backing cache is left
   * intact: its own per-user keys keep the two accounts isolated.
   */
  clearCachedIntervals() {
    this._intervals.clear();
  }

  /**
   * Decrypt a v3 envelope.
   * @param {string|number} channelId
   * @param {string|number} messageId
   * @param {string} envelope
   * @returns {Promise<string>}
   */
  async decrypt(channelId, messageId, envelope) {
    if (typeof envelope !== "string" || !envelope.startsWith(WIRE_PREFIX)) {
      throw new Error("not a v3 ratchet envelope");
    }
    const tail = envelope.slice(WIRE_PREFIX.length);
    const colon = tail.indexOf(":");
    if (colon < 0) {
      throw new Error("malformed v3 envelope");
    }
    const intervalIdStr = tail.slice(0, colon);
    const b64 = tail.slice(colon + 1);
    // Exact canonical check: comparing against String(Number(...)) would
    // itself round a 64-bit interval id and wrongly reject valid envelopes.
    if (!DECIMAL_ID_RE.test(intervalIdStr)) {
      throw new Error("invalid interval id in envelope");
    }
    const blob = base64ToBytes(b64);
    if (blob.length <= NONCE_BYTES) {
      throw new Error("envelope too short to contain nonce");
    }
    const nonce = blob.slice(0, NONCE_BYTES);
    const ciphertext = blob.slice(NONCE_BYTES);

    const interval = await this._findInterval(channelId, intervalIdStr);
    if (!interval) {
      throw new Error("interval not found locally or on server");
    }
    if (
      idToDecimalString(interval.interval_id, "interval.interval_id") !==
      intervalIdStr
    ) {
      throw new Error("interval mismatch");
    }
    const startKey = base64ToBytes(interval.start_key);
    if (startKey.length !== KEY_BYTES) {
      throw new Error("start key has unexpected length");
    }
    const key = await this._deriveKey(startKey, intervalIdStr, nonce, messageId);
    const aad = encoder.encode(WIRE_PREFIX + intervalIdStr);
    let plaintext;
    try {
      plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: nonce, additionalData: aad },
        key,
        ciphertext,
      );
    } catch (err) {
      throw new Error(
        "decryption failed: " + (err && err.message ? err.message : "unknown"),
        { cause: err },
      );
    }
    return decoder.decode(plaintext);
  }

  /**
   * Encrypt plaintext for a channel. Used by tests and by tools
   * that need to produce a server-compatible envelope without
   * going through the API.
   * @param {string|number} channelId
   * @param {string|number} messageId
   * @param {string} plaintext
   * @returns {Promise<string>}
   */
  async encrypt(channelId, messageId, plaintext) {
    const interval = await this.getActiveInterval(channelId);
    if (!interval) {
      throw new Error("no active interval for channel");
    }
    const intervalIdStr = idToDecimalString(
      interval.interval_id,
      "interval.interval_id",
    );
    const startKey = base64ToBytes(interval.start_key);
    const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
    const key = await this._deriveKey(startKey, intervalIdStr, nonce, messageId);
    const aad = encoder.encode(WIRE_PREFIX + intervalIdStr);
    const ct = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv: nonce, additionalData: aad },
        key,
        encoder.encode(plaintext),
      ),
    );
    return WIRE_PREFIX + intervalIdStr + ":" + bytesToBase64(concat(nonce, ct));
  }

  /**
   * HKDF-SHA256 -> AES-GCM CryptoKey. The CryptoKey is
   * non-extractable so the raw key never leaves the Web Crypto
   * sandbox.
   * @param {Uint8Array} ikm
   * @param {string} intervalIdStr
   * @param {Uint8Array} nonce
   * @param {string|number} messageId
   * @returns {Promise<CryptoKey>}
   */
  async _deriveKey(ikm, intervalIdStr, nonce, messageId) {
    const salt = encoder.encode(intervalIdStr);
    const messageIdStr = idToDecimalString(messageId, "messageId");
    const info = concat(
      nonce,
      encoder.encode(messageIdStr),
      encoder.encode(CONTEXT_TAG),
    );
    const baseKey = await crypto.subtle.importKey(
      "raw",
      toBytes(ikm),
      "HKDF",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info,
      },
      baseKey,
      { name: "AES-GCM", length: KEY_BYTES * 8 },
      false,
      ["encrypt", "decrypt"],
    );
  }

  /**
   * Resolve an interval by id, preferring the cached active
   * interval, falling back to a server fetch, and finally
   * scanning the list endpoint if needed.
   * @param {string|number} channelId
   * @param {number} intervalId
   * @returns {Promise<object|null>}
   */
  async _findInterval(channelId, intervalIdStr) {
    const active = await this.getActiveInterval(channelId);
    if (
      active &&
      idToDecimalString(active.interval_id, "interval.interval_id") ===
        intervalIdStr
    ) {
      return active;
    }
    if (this.api && typeof this.api.getChannelIntervals === "function") {
      try {
        const list = await this.api.getChannelIntervals(String(channelId));
        if (Array.isArray(list)) {
          for (const item of list) {
            if (
              idToDecimalString(item.interval_id, "interval.interval_id") ===
              intervalIdStr
            ) {
              return item;
            }
          }
        }
      } catch (err) {
        void err;
      }
    }
    return null;
  }
}

const _internals = {
  toBytes,
  concat,
  bytesToBase64,
  base64ToBytes,
  constantTimeEqual,
  idToDecimalString,
  RATCHET_MIRROR_CAP,
  WIRE_PREFIX,
  CONTEXT_TAG,
  NONCE_BYTES,
  KEY_BYTES,
};

const cjsModule = typeof globalThis !== "undefined" ? globalThis.module : undefined;
if (cjsModule && cjsModule.exports) {
  cjsModule.exports = { PlexiRatchet, _internals };
}
if (typeof globalThis !== "undefined") {
  globalThis.PlexiRatchet = PlexiRatchet;
  globalThis.__plexiRatchetInternals = _internals;
}
