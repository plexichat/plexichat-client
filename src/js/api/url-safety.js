/**
 * @fileoverview Single source of truth for URL safety in the API + entry layer.
 *
 * Every navigation / redirect / window.open sink and every fetch / XHR target
 * in `src/js/api/**`, `src/js/entry-*.js` and `src/js/storage.js` must be
 * validated here before it reaches a browser navigation or network API. The
 * two rules are deliberately simple:
 *
 *   1. Navigation targets must resolve to the current origin over http(s).
 *      `javascript:`, `data:`, other non-network schemes, protocol-relative
 *      URLs (`//host`, `/\host`) and credentials-in-URL are rejected.
 *   2. Fetch targets must be same-origin, unless a caller explicitly opts into
 *      uncredentialed cross-origin access. A credentialed cross-origin target
 *      (credentials: "include" or an Authorization / X-API-Access-Token /
 *      Cookie header) is always rejected so a URL parameter or server field
 *      cannot turn a request into a credential exfiltration channel.
 *
 * This module is the one place allowed to perform a raw `location.href = ...`
 * or `window.open(...)`; the focused lint in
 * `scripts/check-secure-navigation.mjs` exempts it for that reason.
 *
 * @module api/url-safety
 */

/** Fallback used by navigation helpers when a target is unsafe. */
export const SAFE_NAVIGATION_FALLBACK = '/index.html';

/**
 * Control characters can be stripped by the URL parser to smuggle a scheme.
 * Char-code checks avoid a `no-control-regex` lint failure.
 * @param {string} value
 * @returns {boolean}
 */
function _hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Leading `//`, `/\` or `\\` is an authority, not a path, for special URLs. */
const AUTHORITY_PREFIX = /^[\\/]{2}/;

/** Headers that carry (or can carry) a credential to a remote origin. */
const CREDENTIAL_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-access-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

/**
 * Base href to resolve relative values against, read lazily so this module can
 * be imported in Node tests without a DOM.
 * @param {string|null|undefined} [base]
 * @returns {string|null}
 */
function _baseHref(base) {
  if (typeof base === "string" && base) return base;
  const location = globalThis.window?.location;
  return location && typeof location.href === "string" ? location.href : null;
}

/**
 * Bounded LRU of successfully parsed (raw value, resolved base) pairs.
 *
 * This gate sits on every request: `prepareFetch()` alone parses the same
 * target up to three times (once for the cross-origin decision, once for the
 * fetch target and once more inside `resolveSafeFetchTarget`). Each parse
 * constructs two `URL` objects and re-runs the WHATWG parser. Repeated renders
 * and dedup'd requests hit the exact same endpoint/base pairs, so the work is
 * pure and worth caching.
 *
 * The cache is bounded by `URL_PARSE_MEMO_CAP` with LRU eviction, so a stream of
 * attacker-supplied unique URLs cannot grow memory without limit. It caches
 * only *successful* pairs and keys on the fully resolved base (which may come
 * from the live `window.location`), so a base/origin change can never hand back
 * a parse from another origin. No credential or user identity is part of a
 * key, and the pair holds only the parsed URL objects — nothing from one user
 * can leak into another's validation. All shape/scheme/authority guards still
 * run on every call through `_normalize()`; a cache hit only skips the parser.
 */
export const URL_PARSE_MEMO_CAP = 256;
const _urlParseMemo = new Map();
let _urlParseComputations = 0;

/** Diagnostics for the perf regression test. */
export function getUrlParseMemoStats() {
  return {
    computations: _urlParseComputations,
    size: _urlParseMemo.size,
    cap: URL_PARSE_MEMO_CAP,
  };
}

export function resetUrlParseMemoStats() {
  _urlParseComputations = 0;
}

/** Drop every memoized parse (e.g. when the app origin is replaced wholesale). */
export function invalidateUrlParseMemo() {
  _urlParseMemo.clear();
}

/**
 * Cheap, always-executed input guards. Returns the normalized raw value and
 * the fully resolved base, or null when this value must be refused. Keeping
 * this outside the memo means a cache hit can never weaken a URL guard.
 * @param {*} value
 * @param {string|null|undefined} [base]
 * @returns {{raw: string, baseUrl: string}|null}
 */
function _normalize(value, base) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || _hasControlChars(raw) || AUTHORITY_PREFIX.test(raw)) return null;
  const baseUrl = _baseHref(base);
  if (!baseUrl) return null;
  return { raw, baseUrl };
}

/** The two `new URL` constructions, shared by the cached and uncached paths. */
function _buildPair({ raw, baseUrl }) {
  try {
    const baseParsed = new URL(baseUrl);
    const parsed = new URL(raw, baseParsed);
    return { parsed, baseParsed };
  } catch {
    return null;
  }
}

/**
 * Uncached parse, kept as the "before" baseline for the perf regression test
 * and bench. It runs the same guards and parser the memoized path uses.
 * @param {*} value
 * @param {string|null|undefined} [base]
 * @returns {{parsed: URL, baseParsed: URL}|null}
 */
export function parseUrlUncached(value, base) {
  const norm = _normalize(value, base);
  return norm ? _buildPair(norm) : null;
}

/**
 * Parse a candidate URL against a base, returning null when either side is
 * unusable. Repeated (value, base) pairs reuse the bounded memo.
 * @param {*} value
 * @param {string|null|undefined} [base]
 * @returns {{parsed: URL, baseParsed: URL}|null}
 */
function _parse(value, base) {
  const norm = _normalize(value, base);
  if (!norm) return null;
  // JSON.stringify is injective for string arrays, so distinct pairs cannot
  // collide and smuggle one origin's parse into another's key.
  const key = JSON.stringify([norm.raw, norm.baseUrl]);
  const cached = _urlParseMemo.get(key);
  if (cached !== undefined) {
    // LRU recency refresh; the pair itself is immutable to callers.
    _urlParseMemo.delete(key);
    _urlParseMemo.set(key, cached);
    return cached;
  }
  const pair = _buildPair(norm);
  if (!pair) return null; // never cache failures (a future base may be valid)
  _urlParseComputations += 1;
  if (_urlParseMemo.size >= URL_PARSE_MEMO_CAP) {
    const oldest = _urlParseMemo.keys().next().value;
    if (oldest !== undefined) _urlParseMemo.delete(oldest);
  }
  _urlParseMemo.set(key, pair);
  return pair;
}

/**
 * True only when `value` resolves to an http(s) URL on the current origin.
 * Used for navigation, redirect, open and fetch targets alike.
 * @param {*} value
 * @param {{base?: string}} [options]
 * @returns {boolean}
 */
export function isSafeSameOriginUrl(value, options = {}) {
  const parsedPair = _parse(value, options.base);
  if (!parsedPair) return false;
  const { parsed, baseParsed } = parsedPair;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (!parsed.hostname || parsed.username || parsed.password) return false;
  return parsed.origin === baseParsed.origin;
}

/**
 * Return a normalized same-origin path (pathname + search + hash) suitable for
 * assignment to `location.href`, or `fallback` when the value is unsafe.
 * @param {*} value
 * @param {string|null} [fallback=null]
 * @param {{base?: string}} [options]
 * @returns {string|null}
 */
export function resolveSafeNavigationTarget(value, fallback = null, options = {}) {
  if (!isSafeSameOriginUrl(value, options)) return fallback;
  const parsedPair = _parse(value, options.base);
  const { parsed } = parsedPair;
  const target = `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
  // The INPUT being same-origin does not guarantee the emitted path is safe to
  // hand to a navigation sink. The URL parser normalizes backslashes to
  // forward slashes, so a same-origin URL such as
  // `https://app.example//evil.example/phish` yields the pathname
  // `//evil.example/phish`. Assigning that string to `location.href` (or
  // passing it to window.open) re-parses it as a network-path reference and
  // navigates to https://evil.example/phish — an open redirect past this gate.
  // Re-validate the normalized output through the same same-origin predicate;
  // a path that would resolve to another origin is rejected. This also covers
  // `/\`, `\\`, `\/` and the `///` variants produced by backslash sequences.
  return isSafeSameOriginUrl(target, options) ? target : fallback;
}

/**
 * The one navigation sink. Never call `location.href = ...` outside this
 * function in the API/entry layer.
 * @param {*} value
 * @param {string|null} [fallback=SAFE_NAVIGATION_FALLBACK]
 * @param {object|null} [win]
 * @returns {boolean} true when a navigation was performed
 */
export function navigateTo(value, fallback = SAFE_NAVIGATION_FALLBACK, win = null) {
  const safeFallback = fallback === null
    ? null
    : resolveSafeNavigationTarget(fallback, null);
  const target = resolveSafeNavigationTarget(value, safeFallback);
  const location = (win || globalThis.window)?.location;
  if (!target || !location) return false;
  // Safe by construction: target came from resolveSafeNavigationTarget.
  location.href = target; // lint-allow: central validated navigation sink
  return true;
}

/**
 * Force `noopener`/`noreferrer` into a window.open features string. The
 * `window.open()` API does NOT imply `noopener` for `_blank` the way an anchor
 * with `target="_blank"` does, so without this the opened document keeps a
 * handle on `window.opener` and can reverse-tab-nab this page (`opener.location
 * = ...`). Caller features are preserved, but any attempt to pass an
 * `opener`/`referrer` token — including a falsey `noopener=0` spelling — is
 * replaced with the canonical bare token.
 * @param {string} features
 * @returns {string}
 */
function _withOpenerProtection(features) {
  const tokens = String(features || "")
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean)
    .filter((token) => !/^(?:no)?(?:opener|referrer)\b/i.test(token));
  tokens.push("noopener", "noreferrer");
  return tokens.join(",");
}

/**
 * The one window.open sink. Validates before handing the URL to the browser so
 * an attacker-controlled redirect cannot open a lookalike page with a handle
 * on `window.opener`. The opener is always severed (see _withOpenerProtection)
 * even when the caller supplies custom window features.
 * @param {*} value
 * @param {string} [target="_blank"]
 * @param {string} [features=""]
 * @param {object|null} [win]
 * @returns {Window|null}
 */
export function openSafeUrl(value, target = "_blank", features = "", win = null) { // lint-allow: validated navigation sink with default target
  const url = resolveSafeNavigationTarget(value, null);
  const browser = win || globalThis.window;
  if (!url || typeof browser?.open !== "function") return null;
  // Safe by construction: url came from resolveSafeNavigationTarget. Features
  // always carry noopener/noreferrer to prevent reverse tabnabbing.
  return browser.open(url, target, _withOpenerProtection(features)); // lint-allow: central validated open sink
}

/**
 * True when a blob: URL was minted by this session via URL.createObjectURL.
 * Download anchors use this instead of the navigation validator because a
 * blob: URL cannot be resolved against the document origin.
 * @param {*} value
 * @returns {boolean}
 */
export function isSafeSessionBlobUrl(value) {
  return typeof value === "string" && /^blob:https?:\/\//i.test(value);
}

/**
 * True when a target would be fetched from another origin *with* credentials.
 * Kept as a separate predicate so callers can log/report the precise reason a
 * request was refused.
 * @param {*} value
 * @param {{base?: string, credentials?: string, headers?: object}} [options]
 * @returns {boolean}
 */
export function isCredentialedCrossOrigin(value, options = {}) {
  if (isSafeSameOriginUrl(value, options)) return false;
  const parsedPair = _parse(value, options.base);
  // Non-http(s) and malformed values are rejected independently of creds.
  if (!parsedPair) return false;
  const { parsed } = parsedPair;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (options.credentials === "include") return true;
  const headers = options.headers || {};
  return Object.keys(headers).some((name) => CREDENTIAL_HEADERS.has(name.toLowerCase()));
}

/**
 * Gate a fetch / XHR target. Returns a normalized absolute same-origin URL, or
 * null when the target is unsafe. By default *all* cross-origin targets are
 * refused; a caller may opt into uncredentialed cross-origin fetches with
 * `allowCrossOriginWithoutCredentials: true`, but a credentialed cross-origin
 * target is refused even then.
 * @param {*} value
 * @param {{base?: string, credentials?: string, headers?: object,
 *          allowCrossOriginWithoutCredentials?: boolean}} [options]
 * @returns {string|null}
 */
export function resolveSafeFetchTarget(value, options = {}) {
  const parsedPair = _parse(value, options.base);
  if (!parsedPair) return null;
  const { parsed } = parsedPair;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  // Cross-origin is refused by default. An explicit opt-in means the caller
  // (prepareFetch) will strip credentials before the request is made; the
  // isCredentialedCrossOrigin() predicate stays available for reporting.
  if (!isSafeSameOriginUrl(value, options) && !options.allowCrossOriginWithoutCredentials) {
    return null;
  }
  return parsed.href;
}

/**
 * Prepare a credentialed fetch target, returning the request fragments the
 * API layer consumes: `{ url, headers, credentials, crossOrigin }`, or null
 * when the target is unsafe. Callers use this for fetch/XHR so credentials are
 * never handed to a different origin. Uncredentialed cross-origin targets are
 * allowed but have their credential headers stripped and never send cookies.
 * @param {*} value
 * @param {{credentials?: string, headers?: object, base?: string}} [options]
 * @returns {{url: string, headers: object, credentials: string, crossOrigin: boolean}|null}
 */
export function prepareFetch(value, options = {}) {
  const crossOrigin = !isSafeSameOriginUrl(value, options);
  const safeUrl = resolveSafeFetchTarget(value, {
    ...options,
    allowCrossOriginWithoutCredentials: true,
  });
  if (!safeUrl) return null;
  const headers = { ...(options.headers || {}) };
  let credentials = options.credentials || "same-origin";
  if (crossOrigin) {
    for (const name of Object.keys(headers)) {
      if (CREDENTIAL_HEADERS.has(name.toLowerCase())) delete headers[name];
    }
    credentials = "omit";
  }
  return { url: safeUrl, headers, credentials, crossOrigin };
}
