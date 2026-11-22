/**
 * Pure filename/path sanitizers for PlexiStash uploads.
 *
 * Kept free of DOM/module side effects so they can be unit-tested in isolation
 * (importing upload.js directly installs document drop listeners). Browsers
 * already sanitize File.name, but ``uploadStashFiles`` is also callable
 * programmatically, so the strings that reach the upload payload must be safe
 * on their own: no directory components, traversal segments, or control chars.
 */

// C0 controls and DEL are stripped by code point rather than by a character
// class: a regex literal spelling the range is itself a control-character
// regex, which the linter rejects because in ordinary code that shape is far
// more often an accident (or an injection) than an intended filter.
const stripControlCharacters = (value) =>
    Array.from(value, (char) =>
        char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f ? '' : char,
    ).join('');

/**
 * Reduce a name to a single safe path segment (basename only).
 * @param {*} value
 * @returns {string}
 */
export function safeUploadFilename(value) {
    const part = stripControlCharacters(
        String(value == null ? '' : value)
            .replace(/\\/g, '/')
            .split('/')
            .pop(),
    ).trim();
    return part && part !== '.' && part !== '..' ? part.slice(0, 255) : 'file';
}

/**
 * Normalize a folder-relative path: drop `.`/`..` and empty segments, keep the
 * visible folder structure, and bound length/depth so it cannot be used as a
 * traversal vector in the upload `title`.
 * @param {*} value
 * @returns {string}
 */
export function safeUploadRelativePath(value) {
    return String(value == null ? '' : value)
        .replace(/\\/g, '/')
        .split('/')
        .map((part) => stripControlCharacters(part).trim())
        .filter((part) => part && part !== '.' && part !== '..')
        .map((part) => part.slice(0, 255))
        .slice(0, 32)
        .join('/');
}
