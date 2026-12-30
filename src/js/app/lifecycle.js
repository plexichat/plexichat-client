// Boot routing, user-scoped cache reconciliation, last-chat restore and the
// server-status polling loop.

import {
} from '../suite/shared/navigation.js';
import { loadCurrentUser } from './user-panel.js';
import { readStorage } from '../storage.js';
import { revokeAvatarCaches } from '../ui/avatar.js';
import { clearResponseCache } from '../api/cache.js';
import { parseLinkedMessageId } from '../modules/messages/message-link.js';
import { clearPlexisumLocalData } from '../suite/shared/plexisum-local-data.js';

// Deep links feed decodeURIComponent and then network calls. A malformed
// percent escape threw out of startup, and an unbounded add_friend / invite
// value became an oversized request. Decode defensively and bound every
// URL-derived value before it is used.
const MAX_DEEP_LINK_VALUE_LENGTH = 256;
function decodeRoutePart(value) {
    try {
        const decoded = decodeURIComponent(value);
        return decoded.length <= MAX_DEEP_LINK_VALUE_LENGTH ? decoded : '';
    } catch {
        return '';
    }
}
function boundedParam(value) {
    return value && value.length <= MAX_DEEP_LINK_VALUE_LENGTH ? value : null;
}

export let statusPollRate = 60000; // 60 seconds normal
// Handle of the active server-status poll; startStatusPolling replaces it.
export let statusPollInterval = window.statusPollInterval || null;
export let wsConnected = false; // Track WebSocket connection state

/**
 * Handle initial route from URL for deep linking support
 */
export async function handleInitialRoute() {
  const initialRoute = window.PLEXICHAT_INITIAL_ROUTE || {};
  const path = initialRoute.path || window.location.pathname;
  const route = { ...initialRoute };
  // The channel segment is optional: selectServer() pushes a server-only URL
  // (/app/servers/<id>) whenever a server is opened without a channel, so a
  // reload or shared link to that URL must still land on the server instead of
  // falling through to the last-chat restore.
  const serverChannelMatch = path.match(/^\/app\/servers\/([^/]+)(?:\/channels\/([^/]+))?/);
  const dmMatch = path.match(/^\/app\/dms\/([^/]+)/);
  if (serverChannelMatch) {
    route.server_id ||= decodeRoutePart(serverChannelMatch[1]);
    // decodeURIComponent(undefined) would yield the literal "undefined", so
    // only decode a channel segment that is actually present.
    if (serverChannelMatch[2]) {
      route.channel_id ||= decodeRoutePart(serverChannelMatch[2]);
    }
  } else if (dmMatch) {
    route.channel_id ||= decodeRoutePart(dmMatch[1]);
  }

  // Check for URL parameters (e.g., add_friend from QR code)
  const urlParams = new URLSearchParams(window.location.search);
  const addFriendId = boundedParam(urlParams.get("add_friend"));
  const inviteCode = boundedParam(urlParams.get("invite"));
  // A shared message link opens its channel and then jumps to the message.
  const linkedMessageId = parseLinkedMessageId(window.location.search);

  if (addFriendId) {
    // Handle add friend from QR code
    window.selectServer("home");
    // Wait for UI to be ready, then send friend request
    setTimeout(() => {
      void (async () => {
        if (String(addFriendId) === String(AppState.currentUser?.id)) {
          window.showToast("You can't add yourself as a friend!", "error");
        } else {
          await window.sendFriendRequest(addFriendId);
        }
        window.history.replaceState({}, "", "/app");
      })().catch((error) => {
        console.error("Deep-link friend request failed:", error);
        window.showToast("Unable to send friend request", "error");
      });
    }, 500);
    return;
  }

  if (inviteCode) {
    // Handle server invite
    window.selectServer("home");
    setTimeout(() => {
      void (async () => {
        await window.handleInviteCode(inviteCode);
        window.history.replaceState({}, "", "/app");
      })().catch((error) => {
        console.error("Deep-link invite handling failed:", error);
        window.showToast("Unable to open invite", "error");
      });
    }, 500);
    return;
  }

  // Parse the path to determine what to show
  if (path.startsWith("/app/servers/") && route.server_id) {
    // Navigate to specific server
    const serverId = route.server_id;
    const channelId = route.channel_id;

    // Check if server exists in loaded servers
    const server = AppState.servers.find(
      (s) => String(s.id) === String(serverId),
    );
    if (server) {
      // Do not let the server's default-channel auto-selection race the
      // requested deep-linked channel. Loading with autoSelectDefault=false
      // leaves routing in control and keeps the URL/title stable.
      await window.selectServer(server.id, false);
      if (channelId) {
        const channels = AppState.channels[server.id] || [];
        const channel = channels.find(
          (c) => String(c.id) === String(channelId),
        );
        if (channel) {
          await window.selectChannel(channel.id);
          if (linkedMessageId && typeof window.scrollToMessage === "function") {
            window.scrollToMessage(linkedMessageId);
          }
        } else {
          window.showToast("Channel not found or you do not have access", "error");
        }
      }
    } else {
      // Server not found, go home
      await window.selectServer("home");
      window.showToast("Server not found or you are not a member", "error");
    }
  } else if (path.startsWith("/app/dms")) {
    // Navigate to DMs
    await window.selectServer("home");
    if (route.channel_id) {
      // Select specific DM channel
      await window.selectChannel(route.channel_id);
      if (linkedMessageId && typeof window.scrollToMessage === "function") {
        window.scrollToMessage(linkedMessageId);
      }
    } else {
      await autoOpenLastChat();
    }
  } else if (path === "/app/friends") {
    await window.selectServer("home", false);
    await autoOpenLastChat();
  } else {
    // Default: go home and restore last chat
    await autoOpenLastChat();
  }
}

// Browser-scoped caches that are NOT namespaced by user id. The notification
// and relationship caches build per-user keys, but these do not: if a second
// account signs in on this browser (an account switch that never goes through
// clearCache/logout), the previous account's data is still sitting here.
//  * plexichat-recent-dms / last-channel-id / last-dm / fixed-dm-id leak the
//    previous user's channel ids and drive prefetches to channels they cannot
//    see (spurious 404s).
//  * plexichat_api_cache holds persisted GET responses for user-specific
//    endpoints (/users/@me/settings, /users/@me/features). A fresh load within
//    the TTL would restore the *previous* account's settings snapshot.
//  * plexichat_url_previews is a browsing-history-like cache of URLs seen in
//    the previous account's messages; it is cleared on logout too.
const USER_SCOPED_BROWSER_CACHE_KEYS = [
  "plexichat-recent-dms",
  "plexichat-last-channel-id",
  "plexichat-last-dm",
  "plexichat-fixed-dm-id",
  "plexichat_api_cache",
  "plexichat_url_previews",
];

// In addition to the persisted marker below, remember the last reconciled
// identity in memory. clearCache()/logout removes "plexichat-active-user-id"
// from localStorage but does not reset the tab's in-memory maps, so a fresh
// login in the same tab would otherwise look like a first boot (previous ===
// null) and keep the previous account's data in memory.
let lastReconciledUserId = null;

/**
 * Reset the in-memory, channel-keyed state that is meaningful only for one
 * signed-in account. lastRead/unreadCounts hold channel IDs and read
 * positions from whichever account last populated them; leaving them in place
 * would show the new account the previous account's read dividers and unread
 * markers (and retain those identifiers for the whole session).
 */
function clearInMemoryUserState() {
  // Image URL caches are not namespaced by user id. A same-tab account switch
  // must drop loaded and in-flight avatars so user A's image can never be
  // painted onto user B's element after the switch.
  try { revokeAvatarCaches(); } catch { /* avatar caches unavailable */ }
  // The API response cache is keyed only by `METHOD:endpoint`, with no account
  // identity. Cookie-only sessions have no JS-visible token, so request()'s
  // credential-scope guard cannot invalidate it on a same-tab switch; without
  // this the new account is served the previous account's /users/@me body.
  try { clearResponseCache(); } catch { /* response cache unavailable */ }
  // Server-activity markers are keyed by gateway-supplied server ids and are
  // not namespaced by user. Drop them on a same-tab account switch so user A's
  // activity dots can never leak into user B's session. Resolved via the window
  // seam (set by the servers module) to avoid an import cycle during boot.
  try { globalThis.window?.clearServerActivity?.(); } catch { /* activity map unavailable */ }
  // A pending server switch is guarded per account, but a same-tab switch must
  // still release any in-flight guard so the new account can navigate freely.
  try { globalThis.window?.clearServerSwitchState?.(); } catch { /* switch guard unavailable */ }
  // Body-level popups opened under the previous account must not survive a
  // same-tab switch: their callbacks / handlers still write into the shared
  // composer or act on the previous account's channel and messages, and a
  // picker show() still pending its lazy chunk load would open over the new
  // account's UI. hide() on the pickers also cancels that pending show
  // (generation guard in lazy-pickers.js, frame cancel in pickers.js).
  try { globalThis.window?.EmojiPicker?.hide?.(); } catch { /* emoji picker unavailable */ }
  try { globalThis.window?.StickerPicker?.hide?.(); } catch { /* sticker picker unavailable */ }
  try { globalThis.window?.ContextMenu?.hide?.(); } catch { /* context menu unavailable */ }
  try { globalThis.window?.MentionAutocomplete?.hide?.(); } catch { /* mention popup unavailable */ }
  try { globalThis.window?.SlashCommands?.hide?.(); } catch { /* slash popup unavailable */ }
  // The composer's pending attachment queue (raw Files plus their preview
  // object URLs) is private to the account that picked them and is not
  // namespaced per user: it lives in AppState and survives a same-tab switch.
  // Left in place, the new account would see the previous account's files in
  // its composer and its next send would upload them under its credentials.
  // clearAttachmentPreviews() empties the queue, revokes the URLs and removes
  // the chips.
  try { globalThis.window?.clearAttachmentPreviews?.(); } catch { /* attachments unavailable */ }
  // Per-channel parked queues hold raw Files from the previous account too;
  // drop them so a channel id shared by both accounts cannot restore them.
  try { globalThis.window?.clearAttachmentScopes?.(); } catch { /* attachment scopes unavailable */ }
  // The gateway's reconnect bookkeeping (queued retry, backoff attempts and
  // resumable session id) belongs to the identity that opened the socket. A
  // retry queued under the previous account would otherwise fire after a
  // same-tab switch, opening a socket with the new credentials while still
  // advertising the old session (HELLO -> RESUME for a session that is not
  // ours), and the new account's first retry would inherit the old backoff
  // (up to 30s). websocket.js owns the reset; the seam is optional so this
  // reconciliation still works where the gateway module is not loaded.
  try { globalThis.window?.WebSocketManager?.resetForAccountSwitch?.(); } catch { /* gateway unavailable */ }
  try {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    if (!state) return;
    if (state.lastRead) state.lastRead = {};
    if (state.unreadCounts) state.unreadCounts = {};
    // Server-keyed role/permission/member caches are not namespaced by the
    // signed-in user. loadRolesForMembers() short-circuits on a cached
    // AppState.roles[serverId], so without this a same-tab account switch (or a
    // logout that wipes only localStorage) leaves the previous account's role
    // names/colours/hoist flags and permission grants in memory: user B would
    // render user A's cached roles for shared servers and hasPermission() could
    // read a stale grant. Drop them so the next selectServer() refetches fresh,
    // credentialed data under the new identity.
    if (state.roles) state.roles = {};
    if (state.permissions) state.permissions = {};
    if (state.members) state.members = {};
  } catch {
    /* state not available in this context */
  }
}

/**
 * Clear browser-scoped caches when a different user logs in on this browser.
 * These keys are not synced from the server and are not per-user namespaced,
 * so without this a new account inherits the previous user's channel IDs and
 * persisted API/settings data.
 * @param {string|number} userId - The authenticated user's ID
 */
export async function reconcileUserScopedCache(userId) {
  if (userId == null) return;
  const identity = String(userId);
  // Observe the notification feed's owner on EVERY reconcile (not only on a
  // switch) so a later switch is detectable. The inbox is private per-user
  // content (titles, previews, sender ids); its feed array, unread badge and
  // mute set are module-level state whose storage keys are namespaced by user,
  // but the tab's in-memory copy is not. Without this, a same-tab account
  // switch leaves user A's notifications mounted for user B. A window seam
  // avoids an import cycle; notifications.js registers the hook when it loads.
  try { globalThis.window?.syncNotificationFeedOwner?.(); } catch { /* notification feed unavailable */ }
  // Observe the thread cache's owner on EVERY reconcile (not only on a switch)
  // so a later switch is detectable. The threads pane caches private thread
  // names/ids/states keyed only by channel id in module state; a same-tab
  // account switch would otherwise leave user A's thread list mounted for
  // user B. A window seam avoids an import cycle; features/thread.js registers
  // the hook when it loads.
  try { globalThis.window?.syncThreadCacheOwner?.(); } catch { /* thread cache unavailable */ }
  // Observe the ratchet interval mirror's owner on EVERY reconcile (not only
  // on a switch) so a later switch is detectable. PlexiRatchet's singleton
  // caches private key material in a module-level, channel-id-keyed map that
  // is consulted before the identity-scoped backing cache and the network.
  // Without this, a same-tab account switch leaves user A's intervals usable
  // for user B even when B's refresh is denied. A window seam avoids an import
  // cycle; features/ratchet.js registers the hook when it loads.
  try { globalThis.window?.syncRatchetCacheOwner?.(); } catch { /* ratchet cache unavailable */ }
  // Observe the Stash thumbnail resolver's owner on EVERY reconcile (not only
  // on a switch) so a later switch is detectable. The resolver caches resolved
  // signed media URLs in a module-level, item-id-keyed map; a cache HIT runs no
  // credential check, so without this a same-tab account switch would hand
  // user B a still-valid URL minted for user A. A window seam avoids an import
  // cycle; stash-home.js registers the hook when it loads.
  try { globalThis.window?.syncStashThumbnailOwner?.(); } catch { /* thumbnail cache unavailable */ }
  // Observe the connection status live region's owner on EVERY reconcile (not
  // only on a switch) so a later switch is detectable. The persistent polite
  // region mirrors connection copy; without this a prior account's status
  // could be read out after a same-tab switch. connection/live-status.js
  // registers the hook when it loads.
  try { globalThis.window?.syncConnectionStatusLiveOwner?.(); } catch { /* connection status unavailable */ }
  // Observe the message-search result live region's owner on EVERY reconcile
  // so a later switch is detectable. Its polite region mirrors the result
  // count; without this a prior account's count could be read out after a
  // same-tab switch. modules/messages/search-live-status.js registers the hook.
  try { globalThis.window?.syncSearchResultsOwner?.(); } catch { /* message search status unavailable */ }
  let switched = false;
  try {
    const key = "plexichat-active-user-id";
    const previous = localStorage.getItem(key);
    if (previous !== null && String(previous) !== identity) {
      USER_SCOPED_BROWSER_CACHE_KEYS.forEach((k) => localStorage.removeItem(k));
      console.log(
        "[reconcileUserScopedCache] User changed; cleared stale browser caches",
      );
      switched = true;
    }
    localStorage.setItem(key, identity);
  } catch {
    /* localStorage unavailable — still reconcile in-memory state below */
  }

  // Reconcile in-memory state for either kind of switch: a direct account
  // switch (caught by the localStorage marker) or a logout that wiped the
  // marker but left this tab's memory intact (caught by the in-memory marker).
  if (lastReconciledUserId !== null && lastReconciledUserId !== identity) {
    switched = true;
  }
  lastReconciledUserId = identity;
  if (switched) {
    clearInMemoryUserState();
    // PlexiSum's browser-wide IndexedDB stores (local drafts, offline workbook
    // cache, per-workbook WAL) are not namespaced by account and hold private
    // workbook bytes. A same-tab switch (or the first boot of a new account
    // after a reload, detected through the persisted marker) must not leave
    // them readable by the next user. Best effort: a blocked delete must not
    // stop the new account from booting.
    try {
      await clearPlexisumLocalData();
    } catch (error) {
      console.warn("[reconcileUserScopedCache] Failed to clear PlexiSum local data:", error);
    }
  }
}

/**
 * Helper to auto-open last conversation or fixed DM based on settings
 * @param {boolean} onlyDMs - If true, only restore DM channels (used when clicking Home)
 */
export async function autoOpenLastChat(onlyDMs = false) {
  console.log(
    `[autoOpenLastChat] Starting startup restoration (onlyDMs=${onlyDMs})...`,
  );

  // Parallelize core data loading for faster startup
  const loadingPromises = [];
  if (!AppState.currentUser) loadingPromises.push(loadCurrentUser());
  if (AppState.servers.length === 0) loadingPromises.push(window.loadServers());
  if (AppState.relationships.length === 0)
    loadingPromises.push(window.loadRelationships());

  if (loadingPromises.length > 0) {
    await Promise.all(loadingPromises);
  }

  // Prioritize keys based on mode. A blocked storage area used to throw here,
  // rejecting the whole startup restoration promise and leaving the app on an
  // empty shell; the defaults simply mean "nothing to restore".
  let lastChannelId = readStorage("plexichat-last-channel-id");
  if (onlyDMs) {
    lastChannelId = readStorage("plexichat-last-dm");
  }

  const dmBehavior = readStorage("plexichat-default-dm-behavior", "last");
  const fixedDmId = readStorage("plexichat-fixed-dm-id");

  console.log(
    `[autoOpenLastChat] State: target=${lastChannelId}, mode=${onlyDMs ? "DMs-only" : "Any"}, behavior=${dmBehavior}`,
  );

  // 1. Prioritize restoring the targeted channel
  if (lastChannelId) {
    console.log(
      "[autoOpenLastChat] Attempting to restore viewed conversation:",
      lastChannelId,
    );

    try {
      const channelResult = await PlexiAPI.getChannel(lastChannelId);
      if (channelResult && !channelResult.error) {
        const sid =
          channelResult.server_id && channelResult.server_id !== "0"
            ? String(channelResult.server_id)
            : "home";

        // If onlyDMs is true, we REFUSE to navigate to a server
        if (onlyDMs && sid !== "home") {
          console.log(
            "[autoOpenLastChat] ignoring server channel for DM-only restoration",
          );
        } else {
          console.log(
            `[autoOpenLastChat] Routing to context: server=${sid}, channel=${lastChannelId}`,
          );
          await window.selectServer(sid, false);

          // Explicitly perform channel selection - removed artificial 200ms delay
          await window.selectChannel(lastChannelId);
          return;
        }
      } else {
        console.warn(
          "[autoOpenLastChat] Channel not accessible or error:",
          channelResult?.error,
        );
        // Stale/deleted channel - clear it so we don't keep retrying a dead target
        const code = channelResult?.error?.code;
        if (code === 404 || code === 403) {
          if (String(localStorage.getItem("plexichat-last-channel-id")) === String(lastChannelId)) {
            localStorage.removeItem("plexichat-last-channel-id");
          }
          if (String(localStorage.getItem("plexichat-last-dm")) === String(lastChannelId)) {
            localStorage.removeItem("plexichat-last-dm");
          }
        }
      }
    } catch (err) {
      console.warn("[autoOpenLastChat] Failed to fetch channel info:", err);
    }
  }

  // 2. Fallback to fixed DM if configured
  if (dmBehavior === "fixed" && fixedDmId) {
    console.log("[autoOpenLastChat] Restoration fallback to fixed DM");
    await window.selectServer("home", false);
    await new Promise(resolve => { setTimeout(resolve, 200); });
    await window.selectChannel(fixedDmId);
    return;
  }

  // 3. Final Fallback: go home
  console.log("[autoOpenLastChat] No restoration target found, going home");

  // BREAK INFINITE LOOP: If we are already in onlyDMs mode, we are likely already on 'home'
  // or called from window.selectServer('home'). Don't call window.selectServer('home', true) again.
  if (onlyDMs) {
    // Just show welcome screen if no restoration possible
    document.getElementById("content-title").textContent = "Welcome";
    document.getElementById("welcome-screen")?.classList.remove("hidden");
    document.getElementById("messages-list")?.classList.add("hidden");
    document.getElementById("message-input-container")?.classList.add("hidden");
  } else {
    await window.selectServer("home", false); // DO NOT allow auto-select here to break recursion

    // Manual welcome screen display
    document.getElementById("content-title").textContent = "Welcome";
    document.getElementById("welcome-screen")?.classList.remove("hidden");
    document.getElementById("messages-list")?.classList.add("hidden");
    document.getElementById("message-input-container")?.classList.add("hidden");
  }
}

export function startStatusPolling() {
  if (statusPollInterval) clearInterval(statusPollInterval);

  // Skip polling if WebSocket is connected (we get real-time updates)
  if (wsConnected && AppState.ws?.readyState === WebSocket.OPEN) {
    console.log("WebSocket connected, skipping status polling");
    return;
  }

  // Don't burn requests while the tab is hidden — the WebSocket (if open)
  // or a visibility-change handler will resume polling when we come back.
  if (typeof document !== "undefined" && document.hidden) {
    console.log("Tab hidden, deferring status polling");
    return;
  }

  pollServerStatus();
  // startStatusPolling can be called from both the visibility handler and the
  // WebSocket disconnect path. Clear any existing loop first, otherwise the
  // old interval is orphaned and keeps polling forever.
  if (statusPollInterval) clearInterval(statusPollInterval);
  statusPollInterval = setInterval(pollServerStatus, statusPollRate);
  window.statusPollInterval = statusPollInterval;
}

/**
 * Stop the status poll loop and release its interval. Safe to call
 * repeatedly (idempotent) and from anywhere — used by logout cleanup
 * and the visibility-change handler.
 */
export function stopStatusPolling() {
  if (statusPollInterval) {
    clearInterval(statusPollInterval);
    statusPollInterval = null;
    window.statusPollInterval = null;
  }
}

// React to tab visibility: stop polling when hidden, resume when visible
// (only if the WebSocket hasn't already taken over the real-time path).
if (typeof document !== "undefined" && !window.__plexiStatusVisibilityBound) {
  window.__plexiStatusVisibilityBound = true;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopStatusPolling();
    } else if (!wsConnected) {
      startStatusPolling();
    }
  });
}

/**
 * Called when WebSocket connects/disconnects to manage polling
 */
window.onWebSocketStateChange = onWebSocketStateChange;
export function onWebSocketStateChange(connected) {
  wsConnected = connected;
  if (connected) {
    // Stop polling when WS is connected
    if (statusPollInterval) {
      clearInterval(statusPollInterval);
      statusPollInterval = null;
      window.statusPollInterval = statusPollInterval;
      console.log("WebSocket connected, stopped status polling");
    }
  } else {
    // Resume polling when WS disconnects - but with a delay to prevent thrashing
    // if the connection is flapping
    setTimeout(() => {
      if (!wsConnected) {
        startStatusPolling();
      }
    }, 5000);
  }
}

export async function pollServerStatus() {
  const result = await PlexiAPI.getStatus();
  if (result.error) return;

  const state = result.state;

  if (state !== "running") {
    // Increase polling rate during non-running states
    if (statusPollRate !== 5000) {
      statusPollRate = 5000;
      clearInterval(statusPollInterval);
      statusPollInterval = setInterval(pollServerStatus, statusPollRate);
      window.statusPollInterval = statusPollInterval;
    }

    if (["maintenance", "shutting_down", "restarting"].includes(state)) {
      showServerStatusNotice(result);
    } else {
      hideServerStatusNotice();
    }
  } else {
    // Reset to normal polling rate
    if (statusPollRate !== 60000) {
      statusPollRate = 60000;
      clearInterval(statusPollInterval);
      statusPollInterval = setInterval(pollServerStatus, statusPollRate);
      window.statusPollInterval = statusPollInterval;
    }

    hideServerStatusNotice();
  }
}

export function showServerStatusNotice(status) {
  const modal = document.getElementById("server-shutdown-modal");
  if (modal) {
    const msgEl = document.getElementById("shutdown-message");
    const detailsEl = document.getElementById("shutdown-details");

    if (msgEl) {
      msgEl.textContent =
        status.message ||
        status.maintenance_message ||
        "The server is undergoing maintenance.";
    }
    if (detailsEl) {
      if (status.estimated_downtime_seconds) {
        const mins = Math.ceil(status.estimated_downtime_seconds / 60);
        detailsEl.textContent = `Estimated downtime: ${mins} minute${mins !== 1 ? "s" : ""}`;
      } else {
        detailsEl.textContent = "";
      }
    }
    modal.classList.remove("hidden");
  }
}

export function hideServerStatusNotice() {
  const modal = document.getElementById("server-shutdown-modal");
  const detailsEl = document.getElementById("shutdown-details");

  if (detailsEl) {
    detailsEl.textContent = "";
  }
  if (modal) {
    modal.classList.add("hidden");
  }
}

// websocket.js is a classic consumer of these two; bridge them for its guards.
window.showServerStatusNotice = showServerStatusNotice;
window.hideServerStatusNotice = hideServerStatusNotice;

// Cross-module bridge: menus and suite restoration call the bare global.
window.autoOpenLastChat = autoOpenLastChat;
