// Snowflake id normalisation shared by the voice method groups.

// ICE servers arrive from the voice API and are handed straight to
// RTCPeerConnection. An unbounded or malformed list is a resource-exhaustion
// vector (thousands of TURN endpoints pollute every peer connection) and a
// place to smuggle non-ICE URLs. Keep only a bounded set of well-formed STUN /
// TURN entries before any of it reaches WebRTC.
const MAX_ICE_SERVERS = 16;
const MAX_ICE_URL_LENGTH = 2048;
const MAX_ICE_CREDENTIAL_LENGTH = 512;
const ICE_URL_SCHEMES = new Set(['stun:', 'stuns:', 'turn:', 'turns:']);

/**
 * @returns {Array|null} a sanitised `iceServers` array, or null when the value
 * is unusable (callers then keep their fallback list).
 */
export function normalizeIceServers(value) {
    if (!Array.isArray(value) || value.length === 0) return null;

    const out = [];
    for (const entry of value) {
        if (out.length >= MAX_ICE_SERVERS) break;
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;

        const rawUrls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
        const urls = [];
        for (const raw of rawUrls) {
            if (typeof raw !== 'string') continue;
            const url = raw.trim();
            if (!url || url.length > MAX_ICE_URL_LENGTH) continue;
            try {
                if (!ICE_URL_SCHEMES.has(new URL(url).protocol)) continue;
            } catch {
                continue;
            }
            if (urls.length < MAX_ICE_SERVERS && !urls.includes(url)) urls.push(url);
        }
        if (urls.length === 0) continue;

        const normalized = { urls: urls.length === 1 ? urls[0] : urls };
        if (typeof entry.username === 'string' && entry.username.length <= MAX_ICE_CREDENTIAL_LENGTH) {
            normalized.username = entry.username;
        }
        if (typeof entry.credential === 'string' && entry.credential.length <= MAX_ICE_CREDENTIAL_LENGTH) {
            normalized.credential = entry.credential;
        }
        if (entry.credentialType === 'password' || entry.credentialType === 'token') {
            normalized.credentialType = entry.credentialType;
        }
        out.push(normalized);
    }
    return out.length > 0 ? out : null;
}

// JSON.parse keeps `__proto__` / `constructor` / `prototype` as ordinary own
// keys. `out[key] = ...` on a fresh `{}` with key `__proto__` invokes the
// inherited setter and reparents `out` to an attacker-chosen object, so a
// normalized voice frame could inherit arbitrary fields. Drop those keys at
// the copy boundary (same guard as snowflakes.js and the websocket receive
// boundary) so they stay inert even if a caller passes untrusted JSON here.
var UNSAFE_COPY_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stringifySnowflakeIds(value) {
    if (Array.isArray(value)) {
        return value.map(function (item) { return stringifySnowflakeIds(item); });
    }
    if (value && typeof value === 'object') {
        var out = {};
        Object.keys(value).forEach(function (key) {
            if (UNSAFE_COPY_KEYS.has(key)) return;
            var item = value[key];
            if (key === 'id' || key.endsWith('_id') || key.endsWith('_ids') ||
                key.endsWith('Id') || key.endsWith('Ids')) {
                if (Array.isArray(item)) {
                    out[key] = item.map(function (v) { return v == null ? v : String(v); });
                } else {
                    out[key] = item == null ? item : String(item);
                }
            } else {
                out[key] = stringifySnowflakeIds(item);
            }
        });
        return out;
    }
    return value;
}


/**
 * Log-safe view of a voice gateway frame.
 *
 * VOICE_SERVER_UPDATE frames arrive over the websocket carrying the media-plane
 * `token` and the ICE list handed to RTCPeerConnection. The `token` is a bearer
 * capability for the voice/media plane, and each TURN entry holds short-lived
 * `username` / `credential` secrets minted for this session; logging the raw
 * frame (CWE-532) hands them to any script or extension running in the page.
 * Return a shallow copy with those fields masked. The original object is never
 * mutated, so the caller can still use the real values.
 * @param {*} data
 * @returns {*} a copy safe to hand to console
 */
/**
 * Mask inline userinfo in a STUN/TURN URL before logging. A TURN credential
 * may arrive embedded in the URL (turn:user:cred@host:3478) instead of the
 * username/credential fields; logging that URL verbatim discloses the
 * short-lived credential (CWE-532). Replace the scheme-to-@ userinfo with a
 * marker and keep host/port/query for debugging. The original is untouched.
 *
 * Use the LAST '@' of the authority: TURN URLs are assembled from operator
 * config verbatim, so a raw '@' can appear inside the userinfo itself (an
 * email-style TURN account, or a password containing '@'). Splitting at the
 * first one left the rest of the userinfo -- the password included -- readable
 * in the log view. A host cannot contain '@', so the last one delimits it.
 * @param {*} url
 * @returns {*} a log-safe URL
 */
function redactIceUrlForLog(url) {
    if (typeof url !== 'string') return url;
    var at = url.lastIndexOf('@');
    if (at === -1) return url;
    var colon = url.indexOf(':');
    var scheme = colon === -1 ? '' : url.slice(0, colon + 1);
    return scheme + '[REDACTED]@' + url.slice(at + 1);
}

export function redactVoiceCredentialsForLog(data) {
    if (!data || typeof data !== 'object') return data;
    const safe = { ...data };
    // The voice server token authenticates media-plane operations for this
    // session (the backend persists it in its media-token registry), so it is a
    // bearer credential even though the client does not currently read it.
    if (Object.prototype.hasOwnProperty.call(safe, 'token')) {
        safe.token = '[REDACTED]';
    }
    if (Array.isArray(data.ice_servers)) {
        safe.ice_servers = data.ice_servers.map((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
            const safeEntry = { ...entry };
            if (Object.prototype.hasOwnProperty.call(safeEntry, 'username')) {
                safeEntry.username = '[REDACTED]';
            }
            if (Object.prototype.hasOwnProperty.call(safeEntry, 'credential')) {
                safeEntry.credential = '[REDACTED]';
            }
            if (Object.prototype.hasOwnProperty.call(safeEntry, 'urls')) {
                var logUrls = safeEntry.urls;
                safeEntry.urls = Array.isArray(logUrls)
                    ? logUrls.map(redactIceUrlForLog)
                    : redactIceUrlForLog(logUrls);
            }
            return safeEntry;
        });
    }
    return safe;
}
