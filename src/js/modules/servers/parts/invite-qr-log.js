/**
 * Log-safe view of a scanned server-invite QR payload.
 *
 * A server invite QR encodes a capability URL: the `/invite/{code}` path
 * segment *is* the credential that authorizes joining the server. The QR
 * scanners used to `console.log` the raw scanned value, handing that token to
 * any script or extension running in the page (CWE-532). Mask the capability
 * segment (and any token-bearing query parameter) before the diagnostic write
 * while keeping the rest of the URL useful for debugging.
 *
 * @param {unknown} raw - raw QR payload (normally a string)
 * @returns {string} - log-safe representation
 */
export function redactInviteCodeForLog(raw) {
    const text = String(raw ?? '');
    return text
        .replace(/(\/invite\/)[^/?#\s]+/gi, '$1[REDACTED]')
        .replace(/([?&](?:token|ticket|code|key|secret)=)[^&#\s]+/gi, '$1[REDACTED]');
}
