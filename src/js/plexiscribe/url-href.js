/**
 * Shared URL-href hardening for PlexiScribe.
 *
 * The WHATWG URL parser removes every ASCII tab (0x09) and newline (0x0A,
 * 0x0D) from a URL *before* interpreting its scheme. A scheme check performed
 * on the raw string can therefore be bypassed: `java\nscript:alert(1)` and
 * `java\tscript:alert(1)` do not match `/^[a-z][a-z0-9+.-]*:/`, so a naive
 * allowlist accepts them, but the browser resolves the anchor's href to
 * `javascript:alert(1)` and clicking it executes script in the app origin.
 * The same trick defeats checks for `data:`, `vbscript:` and `file:`.
 *
 * Strip all C0 control characters and DEL from a candidate URL *before* any
 * scheme check or DOM assignment, so what we validate is exactly what the
 * browser navigates to. No legitimate hyperlink needs those characters.
 */

/**
 * Remove C0 control characters (< 0x20) and DEL (0x7f) from a URL candidate.
 * Uses char-code checks rather than a regex so no-control-regex lint stays
 * quiet and the behaviour is identical in every runtime.
 *
 * @param {*} value raw URL candidate
 * @returns {string} the URL with control characters removed
 */
export function stripUrlControlChars(value) {
    const raw = String(value == null ? '' : value);
    let out = '';
    for (let i = 0; i < raw.length; i += 1) {
        const code = raw.charCodeAt(i);
        if (code >= 0x20 && code !== 0x7f) out += raw[i];
    }
    return out;
}
