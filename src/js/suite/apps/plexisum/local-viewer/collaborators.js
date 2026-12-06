/**
 * Collaborator presence and cursor badges for the PlexiSum workspace.
 *
 * Names are never truncated in the DOM (the 12-character cut made two
 * colleagues with the same prefix indistinguishable). Long names wrap/ellipsis
 * via CSS only, and the full value stays in the text node, title and a11y name.
 * Each user gets a stable color derived from their id so a badge always matches
 * their presence chip.
 */

const CURSOR_TTL_MS = 6000;

// Badges are keyed by the actor id carried on each remote operation frame.
// Without a bound, a stream of frames with many distinct ids (or a large
// collaborator list) can pin an unbounded number of badge nodes and timer
// handles in the DOM for the whole TTL. Cap the live badges and evict the
// oldest when a new actor arrives; a single badge is purely cosmetic and its
// loss never affects the underlying cell data.
export const CURSOR_BADGE_LIMIT = 50;

/** Stable 32-bit hash of an arbitrary id (FNV-1a). */
export function hashId(value) {
    const text = String(value ?? '');
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/** A readable, deterministic color for a user id. */
export function collaboratorColor(userId) {
    const hash = hashId(userId);
    const hue = hash % 360;
    const saturation = 58 + (hash >>> 9) % 22;
    const lightness = 38 + (hash >>> 17) % 14;
    return `hsl(${hue} ${saturation}% ${lightness}%)`;
}

/** The full display name for a presence record. */
export function collaboratorName(user) {
    if (!user) return 'Unknown collaborator';
    return String(user.username || user.display_name || user.name || `user-${user.user_id}`);
}

/** A presence chip carrying the complete name and the user's color. */
export function renderPresenceChip(user, doc = globalThis.document) {
    const name = collaboratorName(user);
    const color = collaboratorColor(user?.user_id ?? name);
    const chip = doc.createElement('span');
    chip.className = 'plexisum-presence-chip plexisum-presence-chip-named';
    chip.style.setProperty('--collaborator-color', color);
    chip.textContent = name;
    chip.title = name;
    chip.setAttribute('aria-label', `${name} is viewing this workbook`);
    const dot = doc.createElement('span');
    dot.className = 'plexisum-presence-dot';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.backgroundColor = color;
    chip.prepend(dot);
    return chip;
}

/**
 * Build the overlay that floats a badge at a collaborator's last edited cell.
 * Returns the layer element with ``show``/``hide``/``clear`` helpers attached.
 */
export function createCursorLayer(host, doc = globalThis.document) {
    const layer = doc.createElement('div');
    layer.className = 'plexisum-collab-cursors';
    layer.setAttribute('aria-hidden', 'true');
    if (host && typeof host.appendChild === 'function') host.appendChild(layer);
    const badges = new Map();
    const timers = new Map();

    function hide(userId) {
        const key = String(userId);
        const badge = badges.get(key);
        if (badge) badge.remove();
        badges.delete(key);
        if (timers.has(key)) {
            clearTimeout(timers.get(key));
            timers.delete(key);
        }
    }

    function show({ userId, name, row, column, address }) {
        if (userId == null) return null;
        hide(userId);
        // Evict the least-recently shown badge before adding a new one so both
        // `badges` and `timers` stay bounded (hide clears both for the evicted
        // key). Re-showing the same user deletes/re-adds its key, so repeatedly
        // active collaborators are never the ones dropped.
        while (badges.size >= CURSOR_BADGE_LIMIT) {
            const oldest = badges.keys().next().value;
            if (oldest === undefined) break;
            hide(oldest);
        }
        const badge = doc.createElement('div');
        badge.className = 'plexisum-collab-cursor';
        const color = collaboratorColor(userId);
        badge.style.setProperty('--collaborator-color', color);
        badge.dataset.userId = String(userId);
        const label = doc.createElement('span');
        label.className = 'plexisum-collab-cursor-name';
        label.textContent = name || collaboratorName({ user_id: userId });
        badge.appendChild(label);
        const where = doc.createElement('span');
        where.className = 'plexisum-collab-cursor-cell';
        where.textContent = address || `${String.fromCharCode(65 + (Math.max(0, Number(column) || 0) % 26))}${Math.max(0, Number(row) || 0) + 1}`;
        badge.appendChild(where);
        layer.appendChild(badge);
        badges.set(String(userId), badge);
        timers.set(String(userId), setTimeout(() => hide(userId), CURSOR_TTL_MS));
        return badge;
    }

    function clear() {
        for (const key of Array.from(badges.keys())) hide(key);
        layer.remove();
    }

    layer.show = show;
    layer.hide = hide;
    layer.clear = clear;
    layer.badges = badges;
    return layer;
}
