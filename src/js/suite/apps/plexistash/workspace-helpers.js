/**
 * Small pure helpers for the PlexiStash workspace.
 *
 * They hold no DOM state and close over nothing, so they live beside the
 * workspace module instead of inside its mount function.
 */

/** Build a decorative Phosphor icon node. @param {string} name */
export function createIcon(name) {
    const icon = document.createElement('i');
    icon.className = `ph ph-${String(name || 'file').replace(/^ph-/, '')}`;
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

/** @param {number} bytes */
export function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Normalize the possible user-search response shapes into
 * ``{id, username, display_name}`` entries. The global search endpoint has no
 * documented stable envelope, so every reasonable key is tolerated.
 * @param {*} result ApiResponse from searchUsersGlobal (or a plain array).
 * @returns {Array<{id: string|number, username: string, display_name?: string}>}
 */
export function extractSearchUsers(result) {
    const raw = Array.isArray(result)
        ? result
        : (result?.items || result?.results || result?.users || result?.data?.items || result?.data?.users || []);
    if (!Array.isArray(raw)) return [];
    const users = [];
    for (const user of raw) {
        if (!user || typeof user !== 'object') continue;
        const id = user.id ?? user.user_id ?? user.userId;
        if (id === undefined || id === null || id === '') continue;
        const username = String(user.username || user.name || '').trim() || `User ${id}`;
        const displayName = String(user.display_name || user.full_name || '').trim();
        users.push({ id, username, display_name: displayName });
    }
    return users;
}
