/**
 * Safe filenames for browser downloads in PlexiSuite.
 *
 * Suggested download names are app data: a shared Stash item title, a workbook
 * title, or a filename returned by an export endpoint. None of them is a local
 * path the user chose, yet `a.download` used to receive them verbatim. That
 * leaks `../../` segments, absolute/Windows paths, NUL/control characters and
 * over-long names into the download suggestion (and, for non-blob URLs, into
 * navigation). Reduce every value to one bounded basename at the sink.
 */

/** Longest basename we are willing to suggest (matches common filesystems). */
export const MAX_DOWNLOAD_FILENAME_LENGTH = 255;

/** Drop NUL and other control characters without a control-char regex. */
function stripControlChars(text) {
    let out = '';
    for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code >= 32 && code !== 127) out += text[i];
    }
    return out;
}

/**
 * Reduce an untrusted download name to a single safe path segment.
 *
 * @param {unknown} value - raw title / API filename
 * @param {string} [fallback] - name used when the input is empty or traversal-only
 * @returns {string}
 */
export function safeDownloadFilename(value, fallback = 'download') {
    // Control characters (including NUL) go first so they cannot hide a
    // separator or a traversal segment from the basename step below.
    const part = stripControlChars(String(value == null ? '' : value))
        // Treat both separators alike so \..\ and /../ cannot smuggle segments.
        .replace(/\\/g, '/')
        .split('/')
        .pop()
        // Filesystem/shell metacharacters that are unsafe in a saved name.
        .replace(/[<>:"|?*]/g, '_')
        .trim()
        .replace(/^~+/, '')
        .trim();
    if (!part || part === '.' || part === '..') return fallback;
    return part.slice(0, MAX_DOWNLOAD_FILENAME_LENGTH);
}
