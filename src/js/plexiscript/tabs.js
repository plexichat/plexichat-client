/**
 * Pure per-file dirty tracking for PlexiScript editor tabs.
 *
 * Kept DOM-free so the unsaved-changes semantics can be unit tested. Each
 * file carries its own `dirty` flag; the tab renderer turns that into a dot.
 */

/** Mark one file dirty/clean, returning a new files array (never mutating input). */
export function setFileDirty(files, id, dirty) {
    var list = Array.isArray(files) ? files : [];
    return list.map(function (file) {
        if (file.id !== id) return file;
        return { ...file, dirty: !!dirty };
    });
}

/** Clear every dirty flag (called after a successful snapshot save). */
export function clearAllDirty(files) {
    return (Array.isArray(files) ? files : []).map(function (file) {
        return file.dirty ? { ...file, dirty: false } : file;
    });
}

/** True when at least one file has unsaved changes. */
export function hasDirtyFiles(files) {
    return (Array.isArray(files) ? files : []).some(function (file) { return !!file.dirty; });
}

/** Text shown on the tab's dirty indicator (empty string when clean). */
export function dirtyMarker(file) {
    return file && file.dirty ? '\u25cf' : '';
}

export default { setFileDirty, clearAllDirty, hasDirtyFiles, dirtyMarker };
