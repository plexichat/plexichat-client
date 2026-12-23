/**
 * Server rail: loadServers/renderServerList/selectServer, icons, permissions.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

// Shared activity state, imported first: it is a dependency-free leaf, so it
// is evaluated before any module on the server-list/server-unread-create
// cycle can read the binding.
import { serverActivity } from './server-activity.js';

import {
  _queuePrefetch,
  showServerContextMenu,
} from './server-channels-menus.js';

import {
  escapeCssSelector,
} from './server-join-ui.js';

import {
  getUnreadBadgeHtml,
} from '../../../unread-badge-memo.js';

import {
  formatChannelMuteRemaining,
  channelRowMuteState,
  getChannelMuteBadgeHtml,
} from '../../../channel-mute-badge.js';

// Channel/category names are server-controlled. The window.escapeHtml bridge is
// a plain writable global installed by ui/index.js: a page script, DOM-clobbering
// gadget or load-order race can replace it with an identity function and turn
// the innerHTML sinks below into stored XSS. Use the static implementation.
import { escapeHtml } from '../../../ui/sanitize.js';

import { createEmptyState } from '../../../ui/empty-state.js';
import { currentHistoryState, currentPathname, recordView } from '../../../app/view-history.js';

import {
  bumpChannelStateVersion,
  emptyChannelBucket,
  getCachedChannelGroups,
} from '../channels-list-memo.js';

import {
  showElementLoading,
  hideElementLoading,
} from '../../../ui/dom-loading.js';

import {
  focusAfterChannelSwitch,
  isRailTrigger,
} from '../../../app/channel-switch-focus.js';
import { syncViewTitle } from '../../../app/view-title.js';

import {
  labelServerRailItem,
  serverRailKeyActivates,
  restoreServerRailFocus,
  captureServerRailFocus,
  restoreServerRailFocusAfterRender,
} from './server-rail-keyboard.js';

import { applyChannelRovingTabindex } from './channel-roving-tabindex.js';

// A server switch performs several parallel requests (permissions, channels,
// members) before the default channel paints. The rail items stayed clickable
// throughout, so a rapid second click fired a full duplicate round of requests
// while the outgoing server's messages sat in the shared list with no loader.
// Track the active switch per signed-in account so one account's in-flight
// state can never block another's after a same-tab account switch.
const SERVER_SWITCH_IN_FLIGHT = Object.create(null);

// Monotonic token for the newest channel load. A rapid server switch leaves
// getCachedChannels/getServerChannels requests in flight; only the newest one
// may own the shared #channel-list busy flag and paint into it, so a stale
// response cannot clear the busy state of the load that now owns the list.
let channelLoadGeneration = 0;

// A failed fetch is not an empty server. Failures are kept per server id so a
// switch can never paint another server's error panel or reuse its Retry.
const channelLoadFailed = new Set();

// An in-flight fetch is not an empty server either. Per server id, the
// generation of the newest load still pending: renderChannelList() reads this
// so a repaint that lands mid-request (gateway event, mute action, ...) shows
// an explicit loading state instead of "No channels yet". Kept per id and
// generation so a superseded load can never clear the newer one's marker.
const channelLoadsInFlight = new Map();

function serverSwitchScope() {
  const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
  const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
  return id == null ? '' : String(id);
}

/** Drop any pending switch guards (same-tab account switch seam). */
function clearServerSwitchState() {
  for (const scope of Object.keys(SERVER_SWITCH_IN_FLIGHT)) {
    delete SERVER_SWITCH_IN_FLIGHT[scope];
  }
}
window.clearServerSwitchState = clearServerSwitchState;

// The channel actions in channels.js (mute/unmute, gateway create/update/
// delete) repaint the sidebar through the `renderChannelList` global, but this
// runtime renderer never published it -- only the legacy
// modules/servers/channels.js did. A successful mute therefore left the row's
// bell badge and its "muted" accessible name stale until an unrelated reload.
// Publish the same bridge here so every repaint path finds the live renderer.
window.renderChannelList = renderChannelList;

/**
 * In-flight feedback + repeat-click guard around the server selector.
 * The underlying selector is left unchanged; this wrapper owns only the
 * transient busy state, so it can never leak across account switches.
 */
async function selectServer(serverId, autoSelectDefault = true) {
  const fromServerRail = isRailTrigger(document.activeElement);
  const scope = serverSwitchScope();
  if (SERVER_SWITCH_IN_FLIGHT[scope]) return;
  SERVER_SWITCH_IN_FLIGHT[scope] = true;

  const switchItem = document.querySelector(`[data-server-id="${escapeCssSelector(serverId)}"]`);
  const switchItems = document.querySelectorAll('.server-item');
  const messagesList = document.getElementById('messages-list');
  const showLoader = serverId !== 'home' && !!messagesList;

  switchItem?.setAttribute('aria-busy', 'true');
  switchItems.forEach((el) => el.setAttribute('aria-disabled', 'true'));
  // Shared loading helper keeps the message i18n-consistent and replaces the
  // stale outgoing-server content until the new channel paints.
  if (showLoader) showElementLoading(messagesList);

  try {
    return await _selectServer(serverId, autoSelectDefault);
  } finally {
    delete SERVER_SWITCH_IN_FLIGHT[scope];
    switchItem?.removeAttribute('aria-busy');
    switchItems.forEach((el) => el.removeAttribute('aria-disabled'));
    if (showLoader) hideElementLoading(messagesList);
    // Same hand-off as a channel switch: the server rail item can be
    // re-rendered, so an explicit activation must not leave focus on
    // <body>.
    focusAfterChannelSwitch(document, fromServerRail);
  }
}

async function loadServers() {
    // Load from cache first for instant UI if not already populated
    if (AppState.servers.length === 0) {
        const cached = await window.getCachedServers();
        if (cached.length > 0) {
            AppState.servers = cached;
            window.renderServerList();
        }
    }
    
    // Fetch from API
    const result = await PlexiAPI.getServers();
    console.log('[loadServers] API result:', result);
    
    if (result.error) {
        console.error('[loadServers] Error:', result.error);
        // With no cached servers to fall back on, surface the failure to the
        // bootstrap gate instead of letting the shell hang on "Loading".
        if (AppState.servers.length === 0) {
            window.showToast('Failed to load servers', 'error');
            throw new Error(
                result.error.message || 'Failed to load servers'
            );
        }
        return;
    }
    
    // Always update and render when we get valid data from API
    const servers = Array.isArray(result) ? result : [];
    console.log('[loadServers] Servers count:', servers.length);
    AppState.servers = servers;
    await cacheServers(AppState.servers);
    window.renderServerList();
}

/**
 * Check if the current user has a permission in a server
 * @param {string} serverId - Server ID
 * @param {string} permission - Permission name (e.g. 'server.manage')
 * @returns {boolean}
 */
function hasPermission(serverId, permission) {
    if (!serverId) return false;
    
    // Server owner always has all permissions
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (server && String(server.owner_id) === String(AppState.currentUser?.id)) {
        return true;
    }
    
    const perms = AppState.permissions?.[serverId];
    if (!perms) return false;
    
    // Administrator bypass
    if (perms['administrator']) return true;
    
    // Direct match
    if (perms[permission]) return true;
    
    // Wildcard match
    const parts = permission.split('.');
    if (parts.length > 1) {
        if (perms[`${parts[0]}.*`]) return true;
    }
    
    return !!perms['*'];
}

async function renderServerList() {
    const list = document.getElementById('server-list');
    if (!list) {
        console.error('[renderServerList] server-list element not found!');
        return;
    }

    // Reconcile moves rows with insertBefore and drops deleted ones. Both
    // detach the node, which blurs it to <body>. Remember the focused row so
    // keyboard focus survives the re-render (see restore...AfterRender).
    const focusedServerId = captureServerRailFocus(document);
    
    // Ensure Home button exists
    let homeItem = list.querySelector('.server-item.home');
    if (!homeItem) {
        homeItem = document.createElement('div');
        homeItem.className = 'server-item home' + (AppState.currentServer === null ? ' active' : '');
        if (AppState.currentServer === null) homeItem.setAttribute('aria-current', 'page');
        homeItem.dataset.server = 'home';
        homeItem.title = 'Home - Direct Messages & Friends';
        homeItem.setAttribute('aria-label', 'Home - Direct Messages & Friends');
        homeItem.innerHTML = '<i class="ph ph-house"></i>';
        homeItem.onclick = () => window.selectServer('home');
        list.prepend(homeItem);
    } else {
        // Update active state
        if (AppState.currentServer === null) {
            homeItem.classList.add('active');
            homeItem.setAttribute('aria-current', 'page');
        } else {
            homeItem.classList.remove('active');
            homeItem.removeAttribute('aria-current');
        }
    }
    // The Home tile sits beside the server rows in the same rail, so it needs
    // the same button affordances and Enter/Space activation as its siblings.
    // labelServerRailItem is idempotent and does not overwrite the name/title
    // set above. The dataset guard stops a reconciled re-render from stacking
    // duplicate key handlers. The pointer onclick path is left untouched: a
    // role=button <div> does not synthesize a click from Enter/Space, so the
    // two activation paths cannot double-fire.
    labelServerRailItem(homeItem, { label: 'Home - Direct Messages & Friends' });
    if (!homeItem.dataset.railKeyBound) {
        homeItem.dataset.railKeyBound = 'true';
        homeItem.addEventListener('keydown', (keyEvent) => {
            // Modified keys belong to browser / assistive-tech chords.
            if (keyEvent.altKey || keyEvent.ctrlKey || keyEvent.metaKey || keyEvent.shiftKey) return;
            if (!serverRailKeyActivates(keyEvent.key)) return;
            keyEvent.preventDefault();
            keyEvent.stopPropagation();
            window.selectServer('home');
            restoreServerRailFocus(document, 'home');
        });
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
    
    // Keep track of current order to handle reordering if needed (though servers usually don't move much)
    let lastNode = divider;

    AppState.servers.forEach(server => {
        const serverId = String(server.id);
        let item = existingMap.get(serverId);
        
        if (!item) {
            item = document.createElement('div');
            item.className = 'server-item';
            item.dataset.serverId = serverId;
            labelServerRailItem(item, { label: `Select server ${server.name || serverId}` });
            item.addEventListener('click', () => window.selectServer(server.id));
            item.addEventListener('keydown', (keyEvent) => {
                if (!serverRailKeyActivates(keyEvent.key)) return;
                keyEvent.preventDefault();
                keyEvent.stopPropagation();
                window.selectServer(server.id);
                // The rail is reconciled on selection; restore focus to the
                // same server's row so repeated presses keep working even if
                // a caller rebuilt the list instead of reusing the node.
                restoreServerRailFocus(document, serverId);
            });
            item.addEventListener('contextmenu', (e) => showServerContextMenu(e, server));
            
            // Initial icon setup
            updateServerIcon(item, server);
        } else {
            existingMap.delete(serverId); // Mark as visited
        }
        
        // Update properties
        item.title = server.name;
        
        if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
            item.classList.add('active');
            item.setAttribute('aria-current', 'page');
            serverActivity.delete(serverId);
            item.classList.remove('has-activity');
            item.querySelector('.activity-dot')?.remove();
        } else {
            item.classList.remove('active');
            item.removeAttribute('aria-current');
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

        // Ensure correct order in DOM
        if (item.previousSibling !== lastNode) {
            // If it's not where it should be, move it
            if (lastNode.nextSibling) {
                list.insertBefore(item, lastNode.nextSibling);
            } else {
                list.appendChild(item);
            }
        }
        lastNode = item;
    });

    // Remove any remaining items (servers that were deleted/left)
    existingMap.forEach(el => el.remove());

    // The focused row may have been moved or removed above; hand focus back
    // to it (or to the rail container) instead of leaving it on <body>.
    restoreServerRailFocusAfterRender(document, focusedServerId);
}

// The unread path appends a `.activity-dot` child to the same server tile
// while its icon is still loading (renderServerList appends it right after
// starting the load; a gateway markServerActivity can append it at any time).
// Assigning `textContent` deletes that child, but the `has-activity` class
// stays behind, so the next render thinks the dot is already there and never
// re-adds it: the unread cue vanished for good. Swap only the fallback text
// and keep the dot element.
function setServerIconText(item, text) {
    const activityDot = item.querySelector('.activity-dot');
    item.textContent = text;
    if (activityDot) item.appendChild(activityDot);
}

function updateServerIcon(item, server) {
    if (server.icon_url) {
        const serverIconUrl = typeof getServerIconUrl === 'function' ? getServerIconUrl(server.id) : null;
        if (serverIconUrl) {
            // Check if already set to avoid flickering
            const currentBg = item.style.backgroundImage;
            if (!currentBg || !currentBg.includes(serverIconUrl)) {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.onload = () => {
                    item.style.backgroundImage = `url(${serverIconUrl})`;
                    item.style.backgroundSize = 'cover';
                    item.style.backgroundPosition = 'center';
                    setServerIconText(item, '');
                    item.classList.add('has-icon');
                };
                img.onerror = () => {
                    setServerIconText(item, server.name.charAt(0).toUpperCase());
                    item.classList.remove('has-icon');
                    item.style.backgroundImage = '';
                };
                img.src = serverIconUrl;
            }
        }
    } else {
        setServerIconText(item, server.name.charAt(0).toUpperCase());
        item.classList.remove('has-icon');
        item.style.backgroundImage = '';
    }
}

// The rail only shows an activity dot on servers that are not current:
// renderServerList() and markServerActivity() both drop the dot and the shared
// map marker as soon as a server becomes active. The direct switch path used
// to skip that rule, so a server selected from the rail kept its unread dot
// (and map entry) until an unrelated unread event re-rendered the rail.
function clearRailActivity(item, serverId) {
    if (!item) return;
    item.classList.remove('has-activity');
    item.querySelector('.activity-dot')?.remove();
    if (serverId != null) serverActivity.delete(String(serverId));
}

async function _selectServer(serverId, autoSelectDefault = true) {
    console.log('[selectServer] Selecting server:', serverId);
    document.querySelectorAll('.server-item').forEach(el => {
        el.classList.remove('active');
        el.removeAttribute('aria-current');
    });
    
    // Hide server settings button by default
    const serverSettingsBtn = document.getElementById('server-settings-btn');
    
    // Get channel header buttons
    const addDmBtn = document.getElementById('add-dm-btn');
    const channelMenuBtn = document.getElementById('channel-header-menu-btn');
    const mobileMembersBtn = document.getElementById('mobile-members-btn');
    const contentSubtitle = document.getElementById('content-subtitle');
    
    // Clear all typing state when switching servers
    window.MessageState?.clearAllTypingState?.();

    // Body-level popups opened under the outgoing server must not survive
    // into the next one: the emoji/sticker pickers, the context menu and
    // the @mention / slash suggestion popups live outside the composer
    // container this switch hides, and their callbacks/handlers captured
    // the old server's channel, messages and members (a picker callback
    // still inserting into the shared composer, mention results still
    // naming the old server's members). Mirrors the channel-deletion and
    // same-tab account-switch seams. The already-Home second click below
    // also closes the open DM chat, so it counts as a switch too.
    const previousServerId = AppState.currentServer?.id ?? null;
    const nextServerId = serverId === 'home' ? null : serverId;
    const closesOpenChat =
        serverId === 'home' && AppState.currentServer === null && !autoSelectDefault;
    if (String(previousServerId ?? '') !== String(nextServerId ?? '') || closesOpenChat) {
        try { window.EmojiPicker?.hide?.(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide?.(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide?.(); } catch { /* context menu unavailable */ }
        try { window.MentionAutocomplete?.hide?.(); } catch { /* mention popup unavailable */ }
        try { window.SlashCommands?.hide?.(); } catch { /* slash popup unavailable */ }
        // The per-channel thread drawer/pane are the same shape: body-level
        // overlays bound to the outgoing channel's thread. The Home paths
        // below return to Welcome without ever calling selectChannel (the
        // seam that closes them there), so close them here too; a later
        // selectChannel on a server switch re-calling this is a no-op.
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
    }

    if (serverId === 'home') {
        // If we are already on the home screen, a second click should
        // close any open chat and return to the welcome/home page rather
        // than re-opening the most recent DM (see #home-double-click).
        if (AppState.currentServer === null && !autoSelectDefault) {
            AppState.currentChannel = null;
            const homeRailItem = document.querySelector('.server-item.home');
            homeRailItem?.classList.add('active');
            homeRailItem?.setAttribute('aria-current', 'page');
            clearRailActivity(homeRailItem);
            document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
            document.getElementById('members-sidebar')?.classList.add('hidden');
            mobileMembersBtn?.classList.add('hidden');
            serverSettingsBtn?.classList.add('hidden');
            addDmBtn?.classList.remove('hidden');
            channelMenuBtn?.classList.add('hidden');
            document.getElementById('content-title').textContent = 'Welcome';
            syncViewTitle(document);
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
            recordView({ server: 'home', url: '/app' });
            window.MobileManager?.updateActiveNav?.();
            return;
        }
        AppState.currentServer = null;
        AppState.currentChannel = null;
        const homeRailItem = document.querySelector('.server-item.home');
        homeRailItem?.classList.add('active');
        homeRailItem?.setAttribute('aria-current', 'page');
        clearRailActivity(homeRailItem);
        document.getElementById('channel-header').querySelector('h2').textContent = 'Direct Messages';
        document.getElementById('members-sidebar')?.classList.add('hidden');
        mobileMembersBtn?.classList.add('hidden');
        // Hide server settings button when at home
        serverSettingsBtn?.classList.add('hidden');
        // Show add DM button, hide server menu button
        addDmBtn?.classList.remove('hidden');
        channelMenuBtn?.classList.add('hidden');

        if (!autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            syncViewTitle(document);
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }
        
        // Update URL. The DM view shares the home URL space: a DM permalink
        // already names this view, so do not push an intermediate /app entry
        // over it. A fresh DM permalink (no entry state yet) is restored by
        // the route handler right after this -- opening another chat first
        // would push entries nobody asked for.
        const path = currentPathname();
        const onDmPath = path.startsWith('/app/dms/');
        recordView({ server: 'home', url: '/app', sameView: onDmPath });
        const bootDmDeepLink = onDmPath && currentHistoryState() === null;
        try {
            await loadFriendsList();
        } catch (error) {
            console.warn('[selectServer] Failed to load friends list for home view:', error);
        }

        // If autoSelectDefault is true, try to restore last DM (ONLY DMs)
        if (autoSelectDefault && !bootDmDeepLink && typeof autoOpenLastChat === 'function') {
            await autoOpenLastChat(true);
        } else if (autoSelectDefault) {
            document.getElementById('content-title').textContent = 'Welcome';
            syncViewTitle(document);
            if (contentSubtitle) contentSubtitle.textContent = 'Jump back into your conversations or create something new.';
            document.getElementById('welcome-screen')?.classList.remove('hidden');
            document.getElementById('messages-list')?.classList.add('hidden');
            document.getElementById('message-input-container')?.classList.add('hidden');
        }

        window.MobileManager?.updateActiveNav?.();
        
        return;
    }
    
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (!server) {
        console.warn('[selectServer] Server not found:', serverId);
        return;
    }
    
    AppState.currentServer = server;
    // Clear current channel when switching servers to avoid showing old DM
    AppState.currentChannel = null;
    const activeServerItem = document.querySelector(`[data-server-id="${escapeCssSelector(serverId)}"]`);
    activeServerItem?.classList.add('active');
    activeServerItem?.setAttribute('aria-current', 'page');
    clearRailActivity(activeServerItem, serverId);
    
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
                          window.hasPermission(serverId, 'server.manage') ||
                          window.hasPermission(serverId, 'administrator');
        if (serverSettingsBtn) {
            serverSettingsBtn.classList.toggle('hidden', !canManage);
        }
    };
    
    // Start parallel data fetching
    const dataPromises = [
        PlexiAPI.getMyPermissions(serverId).then(perms => {
            if (!perms.error) {
                AppState.permissions = AppState.permissions || {};
                AppState.permissions[serverId] = perms;
                updateServerManagementControls();
                // The composer gate reads these permissions, and the channel
                // may already have been auto-selected while this request was
                // in flight (loadChannels selects inside the same batch).
                window.updateMessageInputStatus?.();
            }
        }),
        loadChannels(serverId, autoSelectDefault),
        loadMembers(serverId)
    ];
    
    updateServerManagementControls();
    
    // Hide add DM button, show server menu button
    addDmBtn?.classList.add('hidden');
    channelMenuBtn?.classList.remove('hidden');
    
    // Update URL. The entry may already name this server (deep link or
    // reload): that entry is the view being restored, so do not stack an
    // intermediate server-only entry on top of it.
    const serverPath = `/app/servers/${serverId}`;
    const path = currentPathname();
    recordView({
        server: serverId,
        url: serverPath,
        sameView: path === serverPath || path.startsWith(`${serverPath}/channels/`),
    });
    
    await Promise.all(dataPromises);
    window.MobileManager?.updateActiveNav?.();
    
    if (!autoSelectDefault) return;

    // Auto-select the default channel for this server
    const channels = AppState.channels[serverId] || [];
    if (channels.length > 0) {
        // First try to find the server's configured default channel
        let defaultChannel = null;
        if (server.default_channel_id) {
            defaultChannel = channels.find(c => String(c.id) === String(server.default_channel_id) && ['text', 'announcement'].includes(c.channel_type));
        }
        // If no default configured, find a channel named "general"
        if (!defaultChannel) {
            defaultChannel = channels.find(c => c.name.toLowerCase() === 'general' && ['text', 'announcement'].includes(c.channel_type));
        }
        // If still no match, just pick the first text-like channel
        if (!defaultChannel) {
            defaultChannel = channels.find(c => ['text', 'announcement'].includes(c.channel_type));
        }
        // Select the channel if found
        if (defaultChannel) {
            await window.selectChannel(defaultChannel.id);
        }
    }
}

async function loadChannels(serverId, autoSelect = true) {
    // Claim the newest load. A rapid server switch supersedes any earlier
    // in-flight load; only the current one may paint into the shared
    // #channel-list or clear its busy flag.
    const generation = ++channelLoadGeneration;
    const key = String(serverId);
    const isCurrent = () =>
        generation === channelLoadGeneration &&
        key === String(AppState.currentServer?.id);

    const list = document.getElementById('channel-list');
    // Clear this server's stale failure before retrying, and expose the
    // in-flight request to assistive tech (the skeleton is purely visual).
    channelLoadFailed.delete(key);
    channelLoadsInFlight.set(key, generation);
    // Only the load that still owns this server's marker may clear it: a
    // superseded load must not hide the newer request's loading state.
    const settleLoad = () => {
        if (channelLoadsInFlight.get(key) === generation) channelLoadsInFlight.delete(key);
    };
    const cached = await getCachedChannels(serverId);
    if (!isCurrent()) {
        settleLoad();
        return;
    }
    if (cached.length > 0) {
        AppState.channels[serverId] = cached;
        bumpChannelStateVersion();
        renderChannelList(serverId);
    } else {
        // Show skeleton while loading. The shimmer is purely visual, so mark
        // the shared list busy for assistive tech until the fetch settles.
        if (list) {
            list.setAttribute('aria-busy', 'true');
            if (typeof renderSkeletonChannels === 'function') {
                list.innerHTML = window.renderSkeletonChannels(5);
            }
        }
    }
    
    const result = await PlexiAPI.getServerChannels(serverId);
    if (!isCurrent()) {
        settleLoad();
        return;
    }
    settleLoad();
    if (list) list.setAttribute('aria-busy', 'false');
    if (result.error) {
        // A failed fetch must not be painted as a loading state or as an
        // empty server. Flag it and render a retryable alert panel instead.
        channelLoadFailed.add(key);
        bumpChannelStateVersion();
        renderChannelList(serverId);
        window.showToast('Failed to load channels: ' + result.error.message, 'error');
        return;
    }
    
    AppState.channels[serverId] = Array.isArray(result) ? result : [];
    // Mirror server-stamped mute state into the local notification
    // suppressor so desktop alerts honor timed server mutes too.
    const muteManager = (typeof NotificationManager !== 'undefined' && NotificationManager)
        || window.NotificationManager;
    if (muteManager && typeof muteManager.syncChannelMute === 'function') {
        for (const channel of AppState.channels[serverId]) {
            if (typeof channel?.notification_muted === 'boolean') {
                muteManager.syncChannelMute(
                    channel.id,
                    channel.notification_muted,
                    channel.notification_muted_until ?? null,
                );
            }
        }
    }
    bumpChannelStateVersion();
    await cacheChannels(serverId, AppState.channels[serverId]);
    if (!isCurrent()) return;
    renderChannelList(serverId);
    
    if (autoSelect && AppState.channels[serverId].length > 0 && !AppState.currentChannel) {
        const textChannel = AppState.channels[serverId].find(c => ['text', 'announcement'].includes(c.channel_type));
        if (textChannel) window.selectChannel(textChannel.id);
    }
}

function openChannelCreator() {
    if (typeof window.openCreateChannelModal === 'function') {
        window.openCreateChannelModal();
    } else {
        window.openModal('create-channel-modal');
    }
}

function renderChannelList(serverId) {
    const list = document.getElementById('channel-list');
    if (!list) return;

    const key = String(serverId);
    const failed = channelLoadFailed.has(key);
    const channels = AppState.channels[serverId] || [];
    // A repaint can land while loadChannels() is still waiting on the network
    // (gateway event, mute action, ...). An empty cache then means "loading",
    // not "this server has no channels": keep the busy flag and paint an
    // explicit loading row instead of the settled empty state below.
    const loading = !failed && channels.length === 0 && channelLoadsInFlight.has(key);
    // Real channel rows (or a terminal error/loading panel) now replace the
    // boot shimmer; release the busy flag only once the request settled.
    list.setAttribute('aria-busy', loading ? 'true' : 'false');

    // Include the failure flag in the render key so an error -> empty/retry
    // transition is never mistaken for an unchanged list.
    const renderKey = JSON.stringify([failed, key]);
    if (failed) {
        if (list._channelErrorRenderKey !== renderKey) {
            list.innerHTML = '<div class="channel-list-empty channel-list-error" role="alert"><p>Could not load channels.</p><button type="button" class="btn btn-secondary channel-list-retry" aria-label="Retry loading channels">Retry</button></div>';
            list.querySelector('.channel-list-retry')?.addEventListener('click', () => { void loadChannels(key, false); });
            list._channelErrorRenderKey = renderKey;
        }
        return;
    }
    list._channelErrorRenderKey = null;

    if (loading) {
        // role=status is a polite live region, so the wait is announced
        // without interrupting the reader, and no empty claim is made.
        list.innerHTML = '';
        const loadingEl = document.createElement('div');
        loadingEl.className = 'channel-list-empty channel-list-loading';
        loadingEl.setAttribute('role', 'status');
        loadingEl.textContent = 'Loading channels…';
        list.appendChild(loadingEl);
        return;
    }

    // Grouping is cached per (server, channel-state version); the old code
    // re-ran these filter passes on every single render.
    const { categories, uncategorized, byCategory } = getCachedChannelGroups(serverId, channels);
    
    list.innerHTML = '';

    // Build into a detached fragment and mount once, collecting rows and
    // the active index as createChannelItem() returns them. Appending
    // every row/header to the live list and then re-scanning it with
    // querySelectorAll('.channel-item') was O(rows) live insertions plus
    // an O(subtree) scan on every render -- the same cost the fragment
    // fix in modules/servers/channels.js removed from that renderer.
    const fragment = document.createDocumentFragment();
    const channelRows = [];
    let activeIndex = -1;
    const appendChannel = (channel) => {
        const item = createChannelItem(channel);
        if (activeIndex < 0 && AppState.currentChannel
            && String(item.dataset.channelId) === String(AppState.currentChannel?.id)) {
            activeIndex = channelRows.length;
        }
        channelRows.push(item);
        fragment.appendChild(item);
    };
    const addChannelBtn = document.createElement('div');
    addChannelBtn.className = 'channel-category';
    addChannelBtn.innerHTML = `
        <span>Channels</span>
        <button class="add-channel-btn" title="Create Channel" aria-label="Create Channel">
            <i class="ph ph-plus"></i>
        </button>
    `;
    addChannelBtn.querySelector('.add-channel-btn').addEventListener('click', openChannelCreator);
    fragment.appendChild(addChannelBtn);

    uncategorized.forEach(appendChannel);

    categories.forEach(category => {
        const catEl = document.createElement('div');
        catEl.className = 'channel-category';
        catEl.innerHTML = `<span class="channel-category-name">${escapeHtml(category.name)}</span>`;
        fragment.appendChild(catEl);

        (byCategory.get(category.id) || emptyChannelBucket()).forEach(appendChannel);
    });

    if (channels.length === 0) {
        // A server with no channels used to render just the "Channels" header:
        // no explanation of why the list is empty and no action inside the
        // panel. createEmptyState() is a role=status region, so the settled
        // result is announced politely, and its CTA matches the header button.
        fragment.appendChild(createEmptyState({
            icon: '#',
            title: 'No channels yet',
            message: "This server doesn't have any channels. Ask a server admin to create one.",
            actionLabel: 'Create channel',
            onAction: openChannelCreator,
            className: 'channel-list-empty',
        }));
    }
    list.appendChild(fragment);
    // A re-render rebuilds every channel row. Derive the sole tab stop
    // from the active channel so the list keeps exactly one Tab stop and
    // the row Tab reaches is the one marked active.
    applyChannelRovingTabindex(channelRows, activeIndex);

}

function createChannelItem(channel) {
    const item = document.createElement('div');
    item.className = 'channel-item';
    item.dataset.channelId = channel.id;
    item.setAttribute('role', 'button');
    // The row is the only focusable trigger for its actions menu (Edit
    // Channel / Create Invite / Slowmode / Mark as Read / Export Transcript /
    // Delete Channel). Advertise the popup and expose the standard Shift+F10 /
    // ContextMenu-key invocation so keyboard and screen-reader users can reach
    // those actions without a right-click.
    item.setAttribute('aria-haspopup', 'menu');
    const muteState = channelRowMuteState(channel);
    const muteRemaining = muteState.muted && muteState.mutedUntil
        ? formatChannelMuteRemaining(muteState.mutedUntil)
        : '';
    const muteSuffix = muteState.muted
        ? (muteRemaining ? `, muted, ${muteRemaining} remaining` : ', muted')
        : '';
    item.setAttribute('aria-label', `${channel.channel_type} channel ${channel.name}${muteSuffix}`);
    
    const isVoice = channel.channel_type === 'voice' || channel.channel_type === 'stage';
    const icon = isVoice 
        ? '<i class="ph ph-speaker-high"></i>'
        : '<i class="ph ph-hash"></i>';
    
    // unread_counts comes from the server; the badge helper coerces before
    // interpolating into innerHTML so a non-numeric payload cannot become live
    // markup, and memoizes the result by count value across re-renders.
    const badgeHtml = getUnreadBadgeHtml(AppState.unreadCounts[channel.id]);
    const muteBadgeHtml = getChannelMuteBadgeHtml(channel);

    item.innerHTML = `${icon}<span>${escapeHtml(channel.name)}</span>${muteBadgeHtml}${badgeHtml}`;
    
    if (AppState.currentChannel?.id === channel.id) {
        item.classList.add('active');
        item.setAttribute('aria-current', 'page');
    }
    const closeMobilePanels = () => {
        if (window.MobileManager?.isMobile) {
            window.MobileManager.closeAllSidebars?.();
        }
    };
    
    // Voice channels have different behavior
    if (isVoice) {
        item.classList.add('voice-channel');
        item.addEventListener('click', () => {
            if (typeof VoiceManager !== 'undefined') {
                if (VoiceManager.currentChannelId === channel.id) {
                    VoiceManager.leaveChannel();
                } else {
                    VoiceManager.joinChannel(channel.id);
                }
                closeMobilePanels();
            } else {
                window.showToast('Voice module not loaded', 'error');
            }
        });
    } else {
        item.addEventListener('click', () => {
            window.selectChannel(channel.id);
            closeMobilePanels();
        });
    }
    item.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            item.click();
        }
    });

    // A keyboard invocation reports clientX/clientY as 0,0. Anchor the menu to
    // the focused row instead of pinning it to the viewport corner, matching
    // the member, message, friend and voice-participant context menus.
    item.addEventListener('keydown', (e) => {
        if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
        e.preventDefault();
        const rect = typeof item.getBoundingClientRect === 'function'
            ? item.getBoundingClientRect()
            : null;
        const x = rect ? rect.left + 16 : e.clientX;
        const y = rect ? rect.top + Math.min(rect.height, 20) : e.clientY;
        showChannelContextMenu({ clientX: x, clientY: y, preventDefault() {} }, channel);
    });
    
    item.addEventListener('contextmenu', (e) => showChannelContextMenu(e, channel));
    
    // Prefetch messages on hover for immediate channel switching
    if (!isVoice) {
        item.addEventListener('mouseenter', () => {
            if (AppState.currentChannel?.id === channel.id) return;
            if (AppState.messages[channel.id]?.length > 0) return;
            _queuePrefetch([channel.id]);
        });
    }
    
    return item;
}

// Eager prefetch queue: loads recent channels in background, 1 at a time

export {
  loadServers,
  serverActivity,
  hasPermission,
  renderServerList,
  updateServerIcon,
  selectServer,
  clearServerSwitchState,
  loadChannels,
  renderChannelList,
  createChannelItem,
  formatChannelMuteRemaining,
  channelRowMuteState,
  getChannelMuteBadgeHtml,
};
