/** Pure helpers for the PlexiScript split-editor view. */

export function secondaryFileFor(files, activeId) {
    var list = Array.isArray(files) ? files : [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id !== activeId) return list[i];
    }
    return null;
}

export function swapActiveId(activeId, secondaryId) {
    return secondaryId == null ? activeId : secondaryId;
}

export function splitClass(enabled) {
    return enabled ? 'plexiscript-split' : '';
}

export function canSplit(files) {
    return (Array.isArray(files) ? files : []).length > 1;
}

export default { secondaryFileFor, swapActiveId, splitClass, canSplit };
