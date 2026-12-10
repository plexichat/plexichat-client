/**
 * Channel shortcuts ("bookmark a channel").
 *
 * Renders an ordered shortcuts section at the top of the channel sidebar,
 * lets the channel context menu add/remove a shortcut, and navigates through
 * the existing server/channel switch path on click. The server owns the
 * order and the per-user cap; this module only mirrors the last list it was
 * given and re-reads it after every mutation (no full page reload).
 */

const CONTAINER_ID = 'channel-shortcuts';

/** @type {Array<Object>} Last list returned by the server, in stored order. */
let shortcuts = [];
/** @type {boolean} Whether a list has been loaded (drives the empty state). */
let loaded = false;
/** @type {Promise<void>|null} In-flight list request, shared by callers. */
let loadPromise = null;

const CHANNEL_ICONS = {
    text: 'hash',
    voice: 'speaker-high',
    announcement: 'megaphone',
    stage: 'broadcast',
};

function channelIcon(channelType) {
    return CHANNEL_ICONS[String(channelType)] || 'hash';
}

function unreadCount(channelId) {
    const raw = typeof AppState !== 'undefined' && AppState.unreadCounts
        ? AppState.unreadCounts[String(channelId)]
        : 0;
    const count = Number(raw);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

function shortcutRowLabel(bookmark) {
    const name = bookmark.name ? `#${bookmark.name}` : 'Channel';
    const server = bookmark.server_name ? ` in ${bookmark.server_name}` : '';
    const unread = unreadCount(bookmark.channel_id);
    const unreadText = unread > 0
        ? `, ${unread} unread message${unread === 1 ? '' : 's'}`
        : '';
    return `${name}${server}${unreadText}`;
}

function applyUnreadBadge(row, bookmark) {
    const count = unreadCount(bookmark.channel_id);
    let badge = row.querySelector('.unread-count-badge');
    if (count > 0) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'unread-count-badge';
            badge.setAttribute('role', 'status');
            badge.setAttribute('aria-live', 'polite');
            badge.setAttribute('aria-atomic', 'true');
            row.appendChild(badge);
        }
        const text = count > 99 ? '99+' : String(count);
        if (badge.textContent !== text) badge.textContent = text;
        const label = `${count} unread message${count === 1 ? '' : 's'}`;
        if (badge.getAttribute('aria-label') !== label) badge.setAttribute('aria-label', label);
        if (badge.title !== label) badge.title = label;
    } else if (badge) {
        badge.remove();
    }
    row.setAttribute('aria-label', shortcutRowLabel(bookmark));
}

/**
 * Repaint unread badges on the mounted shortcut rows.
 *
 * Called from the canonical `updateUnreadUI()` (via
 * `window.updateChannelShortcutUnreadBadges`) after unread counts change, so
 * shortcuts share the same live counters as the channel list without
 * duplicating the notification derivation.
 */
export function updateChannelShortcutUnreadBadges() {
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    const byId = new Map(shortcuts.map((item) => [String(item.channel_id), item]));
    container.querySelectorAll('.channel-shortcut-item[data-channel-id]').forEach((row) => {
        const bookmark = byId.get(String(row.dataset.channelId));
        if (bookmark) applyUnreadBadge(row, bookmark);
    });
}

function focusShortcutAt(index) {
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    const rows = container.querySelectorAll('.channel-shortcut-item');
    const target = rows[Math.max(0, Math.min(index, rows.length - 1))];
    if (target) {
        target.focus();
        return;
    }
    container.querySelector('.channel-shortcuts-empty')?.focus();
}

async function openBookmarkedChannel(bookmark) {
    const channelId = String(bookmark.channel_id);
    try {
        const serverId = bookmark.server_id == null ? null : String(bookmark.server_id);
        const currentServerId = AppState.currentServer?.id == null
            ? null
            : String(AppState.currentServer.id);
        if (serverId && serverId !== currentServerId
            && typeof window.selectServer === 'function') {
            await window.selectServer(serverId, false);
        }
        const select = typeof window.selectChannel === 'function'
            ? window.selectChannel
            : (typeof selectChannel === 'function' ? selectChannel : null);
        if (select) await select(channelId);
    } catch (err) {
        console.warn('Failed to open channel shortcut:', err);
        window.showToast?.('Failed to open channel', 'error');
    }
}

function createShortcutRow(bookmark, index) {
    const row = document.createElement('div');
    row.className = 'channel-shortcut-item';
    row.dataset.channelId = String(bookmark.channel_id);
    row.setAttribute('role', 'button');
    row.tabIndex = 0;

    const icon = document.createElement('span');
    icon.className = 'channel-shortcut-icon';
    icon.setAttribute('aria-hidden', 'true');
    const iconEl = document.createElement('i');
    iconEl.className = `ph ph-${channelIcon(bookmark.channel_type)}`;
    icon.appendChild(iconEl);

    const text = document.createElement('span');
    text.className = 'channel-shortcut-text';
    const name = document.createElement('span');
    name.className = 'channel-shortcut-name';
    name.textContent = bookmark.name || 'Channel';
    const server = document.createElement('span');
    server.className = 'channel-shortcut-server';
    server.textContent = bookmark.server_name || '';
    text.appendChild(name);
    if (bookmark.server_name) text.appendChild(server);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'channel-shortcut-remove';
    remove.setAttribute('aria-label', `Remove shortcut ${bookmark.name || 'Channel'}`);
    remove.title = 'Remove shortcut';
    const removeIcon = document.createElement('i');
    removeIcon.className = 'ph ph-x';
    removeIcon.setAttribute('aria-hidden', 'true');
    remove.appendChild(removeIcon);
    remove.addEventListener('click', (event) => {
        event.stopPropagation();
        void removeShortcut(bookmark.channel_id, index);
    });

    row.appendChild(icon);
    row.appendChild(text);
    row.appendChild(remove);

    row.addEventListener('click', () => { void openBookmarkedChannel(bookmark); });
    row.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        row.click();
    });
    applyUnreadBadge(row, bookmark);
    return row;
}

export function renderChannelShortcuts() {
    const container = document.getElementById(CONTAINER_ID);
    if (!container) return;
    container.replaceChildren();

    // Build the header and every row off-document and mount once.
    // Appending each row to the live sidebar container invalidated
    // style/layout per row on every shortcuts re-render (loads, toggles,
    // removes), the same O(rows) live-insertion cost the channel-list
    // fragment fix removed from renderChannelList.
    const fragment = document.createDocumentFragment();

    const header = document.createElement('div');
    header.className = 'channel-category channel-shortcuts-header';
    const headerText = document.createElement('span');
    headerText.textContent = 'Shortcuts';
    header.appendChild(headerText);
    fragment.appendChild(header);

    if (!loaded || shortcuts.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'channel-shortcuts-empty';
        empty.tabIndex = -1;
        empty.textContent = loaded
            ? 'No shortcuts yet. Right-click a channel to bookmark it.'
            : 'Loading shortcuts…';
        fragment.appendChild(empty);
        container.appendChild(fragment);
        return;
    }

    shortcuts.forEach((bookmark, index) => {
        fragment.appendChild(createShortcutRow(bookmark, index));
    });
    container.appendChild(fragment);
}

/**
 * Fetch the caller's shortcuts and repaint the section.
 *
 * Concurrent callers share one request. A failed request keeps the last
 * known list instead of painting an empty (and misleading) section.
 */
export async function loadChannelBookmarks() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
        try {
            if (typeof PlexiAPI === 'undefined' || typeof PlexiAPI.listChannelBookmarks !== 'function') {
                return;
            }
            const result = await PlexiAPI.listChannelBookmarks();
            if (result && result.error) {
                console.warn('Failed to load channel shortcuts:', result.error);
                return;
            }
            const rows = Array.isArray(result?.bookmarks) ? result.bookmarks : [];
            shortcuts = rows.filter((row) => row && row.channel_id != null);
            loaded = true;
            renderChannelShortcuts();
        } finally {
            loadPromise = null;
        }
    })();
    return loadPromise;
}

/** Whether a channel currently has a shortcut in the last loaded list. */
export function isChannelBookmarked(channelId) {
    return shortcuts.some((item) => String(item.channel_id) === String(channelId));
}

export function getChannelShortcuts() {
    return shortcuts.slice();
}

async function removeShortcut(channelId, index = 0) {
    const result = await PlexiAPI.removeChannelBookmark(channelId);
    if (result && result.error) {
        window.showToast?.('Failed to remove shortcut: ' + (result.error.message || 'request failed'), 'error');
        return;
    }
    shortcuts = shortcuts.filter((item) => String(item.channel_id) !== String(channelId));
    renderChannelShortcuts();
    focusShortcutAt(index);
    window.showToast?.('Channel shortcut removed', 'success');
}

async function addShortcut(channel) {
    const result = await PlexiAPI.addChannelBookmark(channel.id);
    if (result && result.error) {
        window.showToast?.('Failed to bookmark channel: ' + (result.error.message || 'request failed'), 'error');
        return;
    }
    const bookmark = result?.bookmark;
    if (bookmark && !isChannelBookmarked(bookmark.channel_id)) {
        shortcuts = [...shortcuts, bookmark];
    }
    loaded = true;
    renderChannelShortcuts();
    window.showToast?.('Channel bookmarked', 'success');
}

/**
 * Add or remove the channel's shortcut from the channel context menu.
 * @param {Object} channel - Channel object with an `id`.
 */
export async function toggleChannelBookmark(channel) {
    if (!channel || channel.id == null) return;
    try {
        if (isChannelBookmarked(channel.id)) {
            const index = shortcuts.findIndex(
                (item) => String(item.channel_id) === String(channel.id),
            );
            await removeShortcut(channel.id, index);
        } else {
            await addShortcut(channel);
        }
    } catch (err) {
        console.warn('Channel shortcut toggle failed:', err);
        window.showToast?.('Failed to update channel shortcut', 'error');
    }
}

/**
 * Install the section and the window bridges used by the context menu and
 * unread repaint. Idempotent: safe to call again after a reconnect.
 */
export function initChannelShortcuts() {
    if (typeof window === 'undefined') return;
    window.toggleChannelBookmark = toggleChannelBookmark;
    window.isChannelBookmarked = isChannelBookmarked;
    window.updateChannelShortcutUnreadBadges = updateChannelShortcutUnreadBadges;
    window.loadChannelBookmarks = loadChannelBookmarks;
    renderChannelShortcuts();
}
