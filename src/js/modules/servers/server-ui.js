import { showServerContextMenu } from './parts/server-channels-menus.js';
/**
 * Server UI Module
 * DOM rendering for the server list, active server states, and icons.
 * Extracted from servers.js
 */

async function loadServers() {
    if (AppState.servers.length === 0) {
        const cached = await window.getCachedServers();
        if (cached.length > 0) {
            AppState.servers = cached;
            window.renderServerList();
        }
    }

    const result = await PlexiAPI.getServers();
    if (result.error) {
        if (AppState.servers.length === 0) {
            window.showToast('Failed to load servers', 'error');
        }
        return;
    }

    const servers = Array.isArray(result) ? result : [];
    AppState.servers = servers;
    await cacheServers(AppState.servers);
    window.renderServerList();
}

// Server activity tracking.
//
// `markServerActivity()` is driven by gateway MESSAGE_CREATE frames, where the
// `server_id`/`guild_id` key is attacker-influenced: a hostile or buggy peer can
// stream an unlimited number of distinct ids. The old unbounded Map grew for
// every one of them (memory exhaustion) and made every later render walk the
// whole set. Bound it with an LRU policy — a hit refreshes recency, and a miss
// at the cap evicts the least-recently-marked server — so the activity dots for
// genuinely busy servers keep working while the map stays bounded. The stored
// value is only a boolean `true`, so eviction can never lose user data.
export const SERVER_ACTIVITY_CACHE_CAP = 512;
const serverActivity = new Map();

/** Drop every server-activity marker (account-switch / test seam). */
export function clearServerActivity() {
    serverActivity.clear();
}

async function renderServerList() {
    const list = document.getElementById('server-list');
    if (!list) return;

    // Ensure Home button exists
    let homeItem = list.querySelector('.server-item.home');
    if (!homeItem) {
        homeItem = document.createElement('div');
        homeItem.className = 'server-item home' + (AppState.currentServer === null ? ' active' : '');
        homeItem.dataset.server = 'home';
        homeItem.title = 'Home - Direct Messages & Friends';
        homeItem.setAttribute('aria-label', 'Home - Direct Messages & Friends');
        homeItem.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>';
        homeItem.onclick = () => window.selectServer('home');
        list.prepend(homeItem);
    } else {
        if (AppState.currentServer === null) homeItem.classList.add('active');
        else homeItem.classList.remove('active');
    }

    // Ensure Divider exists
    let divider = list.querySelector('.server-divider');
    if (!divider) {
        divider = document.createElement('div');
        divider.className = 'server-divider';
        if (homeItem.nextSibling) {
            list.insertBefore(divider, homeItem.nextSibling);
        } else {
            list.appendChild(divider);
        }
    }

    // Reconcile Servers
    const existingItems = Array.from(list.querySelectorAll('.server-item[data-server-id]'));
    const existingMap = new Map(existingItems.map(el => [el.dataset.serverId, el]));

    let lastNode = divider;

    AppState.servers.forEach(server => {
        const serverId = String(server.id);
        let item = existingMap.get(serverId);

        if (!item) {
            item = document.createElement('div');
            item.className = 'server-item';
            item.dataset.serverId = serverId;
            item.addEventListener('click', () => window.selectServer(server.id));
            item.addEventListener('contextmenu', (e) => showServerContextMenu(e, server));
            updateServerIcon(item, server);
        } else {
            existingMap.delete(serverId);
        }

        item.title = server.name;

        if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
            item.classList.add('active');
            serverActivity.delete(serverId);
            item.classList.remove('has-activity');
            item.querySelector('.activity-dot')?.remove();
        } else {
            item.classList.remove('active');
            if (serverActivity.has(serverId)) {
                if (!item.classList.contains('has-activity')) {
                    item.classList.add('has-activity');
                    const dot = document.createElement('div');
                    dot.className = 'activity-dot';
                    dot.setAttribute('role', 'img');
                    dot.setAttribute('aria-label', 'Unread messages');
                    item.appendChild(dot);
                }
            } else {
                item.classList.remove('has-activity');
                item.querySelector('.activity-dot')?.remove();
            }
        }

        if (item.previousSibling !== lastNode) {
            if (lastNode.nextSibling) {
                list.insertBefore(item, lastNode.nextSibling);
            } else {
                list.appendChild(item);
            }
        }
        lastNode = item;
    });

    existingMap.forEach(el => el.remove());
}

function updateServerIcon(item, server) {
    if (server.icon_url) {
        const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(server.id) : null;
        if (serverIconUrl) {
            const currentBg = item.style.backgroundImage;
            if (!currentBg || !currentBg.includes(serverIconUrl)) {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    item.style.backgroundImage = `url(${serverIconUrl})`;
                    item.style.backgroundSize = 'cover';
                    item.style.backgroundPosition = 'center';
                    item.textContent = '';
                    item.classList.add('has-icon');
                };
                img.onerror = () => {
                    item.textContent = server.name.charAt(0).toUpperCase();
                    item.classList.remove('has-icon');
                    item.style.backgroundImage = '';
                };
                img.src = serverIconUrl;
            }
        }
    } else {
        item.textContent = server.name.charAt(0).toUpperCase();
        item.classList.remove('has-icon');
        item.style.backgroundImage = '';
    }
}

async function selectServer(serverId, autoSelectDefault = true) {
    document.querySelectorAll('.server-item').forEach(el => el.classList.remove('active'));

    const serverSettingsBtn = document.getElementById('server-settings-btn');
    const addDmBtn = document.getElementById('add-dm-btn');
    const channelMenuBtn = document.getElementById('channel-header-menu-btn');
    const mobileMembersBtn = document.getElementById('mobile-members-btn');
    const contentSubtitle = document.getElementById('content-subtitle');

    window.MessageState?.clearAllTypingState?.();

    if (serverId === 'home') {
        AppState.currentServer = null;
        AppState.currentChannel = null;
        document.querySelector('.server-item.home')?.classList.add('active');
        document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
        document.getElementById('members-sidebar')?.classList.add('hidden');
        mobileMembersBtn?.classList.add('hidden');
        serverSettingsBtn?.classList.add('hidden');
        addDmBtn?.classList.remove('hidden');
        channelMenuBtn?.classList.add('hidden');

        if (!autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }

        history.pushState({ server: 'home' }, '', '/app');
        try {
            if (typeof loadFriendsList === 'function') {
                await loadFriendsList();
            }
        } catch (error) {
            console.warn('[selectServer] Failed to load friends list for home view:', error);
        }

        if (autoSelectDefault && typeof autoOpenLastChat === 'function') {
            await autoOpenLastChat(true);
        } else if (autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }

        window.MobileManager?.updateActiveNav?.();
        return;
    }

    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (!server) return;

    AppState.currentServer = server;
    AppState.currentChannel = null;
    document.querySelector(`[data-server-id="${window.escapeCssSelector?.(serverId) || serverId}"]`)?.classList.add('active');

    const header = document.getElementById('channel-header');
    if (header) {
        const h2 = header.querySelector('h2');
        if (h2) h2.textContent = server.name;
    }

    document.getElementById('members-sidebar')?.classList.remove('hidden');
    mobileMembersBtn?.classList.remove('hidden');
    if (contentSubtitle) contentSubtitle.textContent = server.description || '';
    const membersSubtitle = document.getElementById('members-sidebar-subtitle');
    if (membersSubtitle) membersSubtitle.textContent = '';

    const updateServerManagementControls = () => {
        const canManage = String(server.owner_id) === String(AppState.currentUser?.id) ||
                          (typeof hasPermission === 'function' && (window.hasPermission(serverId, 'server.manage') || window.hasPermission(serverId, 'administrator')));
        if (serverSettingsBtn) {
            serverSettingsBtn.classList.toggle('hidden', !canManage);
        }
    };

    const dataPromises = [
        PlexiAPI.getMyPermissions(serverId).then(perms => {
            if (!perms.error) {
                AppState.permissions = AppState.permissions || {};
                AppState.permissions[serverId] = perms;
                updateServerManagementControls();
                // The composer gate reads these permissions; refresh it now
                // that the map is authoritative for this server.
                window.updateMessageInputStatus?.();
            }
        }),
        typeof loadChannels === 'function' ? loadChannels(serverId, autoSelectDefault) : Promise.resolve(),
        typeof loadMembers === 'function' ? loadMembers(serverId) : Promise.resolve()
    ];

    updateServerManagementControls();
    addDmBtn?.classList.add('hidden');
    channelMenuBtn?.classList.remove('hidden');

    history.pushState({ server: serverId }, '', `/app/servers/${serverId}`);

    await Promise.all(dataPromises);
    window.MobileManager?.updateActiveNav?.();

    if (!autoSelectDefault) return;

    const channels = AppState.channels[serverId] || [];
    if (channels.length > 0) {
        let defaultChannel = null;
        if (server.default_channel_id) {
            defaultChannel = channels.find(c => String(c.id) === String(server.default_channel_id) && ['text', 'announcement'].includes(c.channel_type));
        }
        if (!defaultChannel) {
            defaultChannel = channels.find(c => c.name.toLowerCase() === 'general' && ['text', 'announcement'].includes(c.channel_type));
        }
        if (!defaultChannel) {
            defaultChannel = channels.find(c => ['text', 'announcement'].includes(c.channel_type));
        }
        if (defaultChannel && typeof selectChannel === 'function') {
            await window.selectChannel(defaultChannel.id);
        }
    }
}

function markServerActivity(serverId, hasActivity) {
    // Gateway ids may arrive as numbers or strings; normalize so the numeric
    // and string forms of one server cannot occupy two distinct cache slots.
    // Empty/absent ids are not real servers — never let them pin an entry.
    if (serverId == null || serverId === '') return;
    const id = String(serverId);
    if (!hasActivity) {
        serverActivity.delete(id);
        return;
    }
    if (serverActivity.has(id)) {
        // Refresh recency: a busy server must survive a flood of other ids.
        serverActivity.delete(id);
    } else if (serverActivity.size >= SERVER_ACTIVITY_CACHE_CAP) {
        const oldest = serverActivity.keys().next().value;
        if (oldest !== undefined) serverActivity.delete(oldest);
    }
    serverActivity.set(id, true);
}

// Attach to window for backward compatibility
window.loadServers = loadServers;
window.renderServerList = renderServerList;
window.updateServerIcon = updateServerIcon;
window.selectServer = selectServer;
window.markServerActivity = markServerActivity;
window.serverActivity = serverActivity;
window.clearServerActivity = clearServerActivity;
// SECURITY (F4): webhook secrets are NEVER cached on `window` (or in any
// long-lived module-level store). They are shown once, in the modal,
// immediately after create/regenerate, and must be re-fetched via token
// regeneration when needed again.

// ES module exports
export { loadServers, renderServerList, updateServerIcon, selectServer, markServerActivity, serverActivity };
