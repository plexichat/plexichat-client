// Validation for the server URL that seeds the API base at boot.
//
// config-bootstrap.js validates window.PLEXICHAT_CONFIG.serverUrl into
// PLEXICHAT_DEFAULT_SERVER, but init.js used to re-read the raw config value
// and prefer it, silently reintroducing every scheme / credential / control
// character case the bootstrap had rejected. Keep the same checks in one
// shared place so no boot path can bypass them.

const MAX_BOOT_SERVER_URL_LENGTH = 2048;

/**
 * True only for a web (http/https) server URL that is safe to hand to the API
 * layer. Mirrors config-bootstrap.js: refuse non-web schemes, embedded
 * credentials, control characters, protocol-relative authorities and
 * oversized values. A malformed or tampered value falls back to the already
 * validated default / same-origin instead of becoming the API base.
 * @param {*} value candidate value (untrusted)
 * @param {string} [locationHref] base used to resolve relative values
 */
export function isValidBootServerUrl(value, locationHref) {
  if (typeof value !== 'string') return false;
  const candidate = value.trim();
  if (!candidate || candidate.length > MAX_BOOT_SERVER_URL_LENGTH) return false;
  // Protocol-relative ("//host") and backslash variants bypass naive scheme
  // checks in several browsers and become an off-origin authority.
  if (/^[\\/]{2}/.test(candidate)) return false;
  for (let i = 0; i < candidate.length; i += 1) {
    const code = candidate.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  // http(s) treats a backslash as a slash, so `https:\evil.example` resolves
  // to `https://evil.example/`. Reject any backslash so a tampered value cannot
  // hide an off-origin authority behind a look-alike host.
  if (candidate.includes('\\')) return false;
  try {
    const base = locationHref ||
      (globalThis.window && globalThis.window.location && globalThis.window.location.href) ||
      'https://localhost/';
    const parsed = new URL(candidate, base);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Pick the first valid boot server URL, in the historical priority order
 * (injected config > stored preference > validated default), falling back to
 * the caller's same-origin value. Every candidate is validated first so a
 * tampered config can no longer outrank the validated default.
 */
export function resolveBootServerUrl(
  { configServerUrl, storedServerUrl, defaultServerUrl, fallbackOrigin },
  locationHref,
) {
  for (const candidate of [configServerUrl, storedServerUrl, defaultServerUrl]) {
    if (isValidBootServerUrl(candidate, locationHref)) return candidate.trim();
  }
  return fallbackOrigin;
}
