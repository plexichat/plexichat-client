// Current-user loading, the user panel and the presence status menu.

import {
} from '../suite/shared/navigation.js';
import { reconcileUserScopedCache } from './lifecycle.js';
import { readStorage, writeStorage } from '../storage.js';
import { setUserPanelStatus } from '../ui/user-panel-status.js';
import { } from './init.js';

// The connected status is echoed from web storage ("plexichat-connected-status")
// and from setUserStatus callers into a `className` template below. A crafted
// value such as "online hidden admin-badge" would otherwise inject arbitrary
// CSS classes into the user panel (UI redressing / hiding security-relevant
// UI) — the same sink already hardened for server presence in members.js via
// normalizePresenceStatus. Restrict the value that reaches the class attribute
// to the tokens the client actually styles; anything unknown degrades to the
// long-standing "offline" fallback.
const PRESENCE_CLASS_TOKENS = new Set(["online", "idle", "dnd", "offline"]);
function safePresenceClass(status) {
  return PRESENCE_CLASS_TOKENS.has(status) ? status : "offline";
}

export async function loadCurrentUser() {
  // Skip redundant cache read if already populated by main init
  if (!AppState.currentUser) {
    try {
      const cachedUser = await window.getCachedUser("current");
      if (cachedUser && (cachedUser.username || cachedUser.id)) {
        AppState.currentUser = {
          ...cachedUser,
          id: cachedUser._actualId || cachedUser.id,
        };
        await updateUserPanel();
      }
    } catch (e) {
      console.warn("[loadCurrentUser] Failed to load cached user:", e);
    }
  }

  // Always verify with server - don't trust cached data for auth
  try {
    const result = await PlexiAPI.getMe();

    if (result.error) {
      const code = result.error.code;
      // Only real auth errors should sign the user out. Transient errors
      // (429 rate limit, 5xx, network) must NOT clear the session or halt
      // startup - continue with the cached user if we have one.
      if (code === 401 || code === 403) {
        handleAuthFailure(
          "Auth check failed: " + (result.error.message || "Unknown error"),
        );
        return null;
      }
      console.warn(
        `[loadCurrentUser] Non-auth error verifying session (code=${code}); continuing with cached user`,
      );
      if (AppState.currentUser) {
        return AppState.currentUser;
      }
      throw new Error(
        result.error.message || "Failed to load user data",
      );
    }

    AppState.currentUser = result;
    reconcileUserScopedCache(result.id);
    await updateUserPanel();

    // Show enforcement modals if needed
    if (result.account_locked) {
      if (typeof showAccountSuspendedModal === "function") {
        window.showAccountSuspendedModal(result.suspension_reason);
      }
    } else if (result.force_username_change) {
      if (typeof showForceUsernameChangeModal === "function") {
        window.showForceUsernameChangeModal();
      }
    }

    // Initialize client-side encryption with user ID and token for stability
    if (window.PlexiCrypto && result.id) {
      const token = window.PlexiAPI?.getToken();
      if (token) {
        PlexiCrypto.init(result.id, token).then((ready) => {
          if (ready) {
            console.log("Client-side cache encryption enabled");
          }
        });
      }
    }

    // Update cache - store actual ID in _actualId field, use 'current' as cache key
    try {
      await window.cacheUser({ ...result, _actualId: result.id, id: "current" });
    } catch {}

    return result;
  } catch (err) {
    console.error("[loadCurrentUser] API call failed:", err);
    // If we have cached data, we can at least show something, but the app might be degraded
    if (AppState.currentUser) {
      return AppState.currentUser;
    }
    throw err;
  }
}

export async function updateUserPanel() {
  if (!AppState.currentUser || !AppState.currentUser.id) return;

  const avatar = document.getElementById("user-avatar");
  const username = document.getElementById("username-display");
  const status = document.getElementById("status-display");
  const presenceDot = document.getElementById("user-presence-dot");
  const userPanel = document.getElementById("user-panel");

  // Ensure user panel is visible
  if (userPanel) {
    userPanel.style.display = "flex";
  }

  if (avatar) window.renderAvatar(avatar, AppState.currentUser);
  if (username) {
    username.textContent = AppState.currentUser.username;
    // `.user-info .username` ellipsizes in the narrow sidebar, but the
    // static HTML title is only the generic "Your username" and was never
    // updated: mirror the full name into title so a truncated name stays
    // recoverable on hover (same pattern as the server rail tiles).
    username.title = AppState.currentUser.username || "";
  }

  // Get preferred connected status from localStorage (set by user in settings)
  const preferredStatus = readStorage("plexichat-connected-status", "online");
  const displayStatus =
    preferredStatus === "invisible" ? "offline" : preferredStatus;

  // Set status immediately from preference (don't wait for API). A custom
  // status is text + at most one emoji; when the cached user carries one it
  // replaces the presence label exactly like a live PRESENCE_UPDATE does.
  if (status) {
    const customStatus =
      typeof AppState.currentUser.custom_status === "string"
        ? AppState.currentUser.custom_status
        : "";
    const customEmoji =
      typeof AppState.currentUser.custom_emoji === "string"
        ? AppState.currentUser.custom_emoji.trim()
        : "";
    const label = customStatus || formatUserStatus(displayStatus);
    setUserPanelStatus(customEmoji ? `${customEmoji} ${label}` : label);
  }
  if (presenceDot) {
    presenceDot.className = `presence-dot ${safePresenceClass(displayStatus)}`;
  }
  AppState.currentUserStatus = preferredStatus;
}

export function formatUserStatus(status) {
  switch (status) {
    case "online":
      return "Online";
    case "idle":
      return "Away";
    case "dnd":
      return "Busy";
    case "invisible":
      return "Invisible";
    default:
      return "Offline";
  }
}

/**
 * Show status selection menu when clicking on user avatar
 */
export function showStatusMenu(e) {
  const items = [
    {
      label: "Online",
      icon: "circle-fill",
      iconClass: "status-icon online",
      action: "online",
      handler: () => setUserStatus("online"),
    },
    { label: "Away", icon: "circle-fill", iconClass: "status-icon idle", action: "idle", handler: () => setUserStatus("idle") },
    { label: "Busy", icon: "circle-fill", iconClass: "status-icon dnd", action: "dnd", handler: () => setUserStatus("dnd") },
    {
      label: "Invisible",
      icon: "circle-fill",
      iconClass: "status-icon invisible",
      action: "invisible",
      handler: () => setUserStatus("invisible"),
    },
    { separator: true },
    {
      label: "Settings",
      icon: "gear",
      action: "settings",
      handler: () => (window.location.href = "/settings"),
    },
  ];

  ContextMenu.show(e.clientX, e.clientY, items);
}

export async function setUserStatus(status) {
  const result = await PlexiAPI.updatePresence(status);
  if (result.error) {
    window.showToast("Failed to update status: " + result.error.message, "error");
    return;
  }

  // Persist the chosen status and keep state in sync
  writeStorage("plexichat-connected-status", status);
  AppState.currentUserStatus = status;

  if (typeof WebSocketManager !== "undefined" && WebSocketManager.isConnected?.()) {
    WebSocketManager.updatePresence(status);
  }

  // Update UI (scrub "invisible" for display, keep the real value in state)
  const statusDisplay = document.getElementById("status-display");
  const presenceDot = document.getElementById("user-presence-dot");
  const displayStatus = status === "invisible" ? "offline" : status;

  if (statusDisplay) setUserPanelStatus(formatUserStatus(displayStatus));
  if (presenceDot) presenceDot.className = `presence-dot ${safePresenceClass(displayStatus)}`;

  window.showToast("Status updated", "success");
}

// live-update.js is a classic script and reaches the panel through the window.
window.updateUserPanel = updateUserPanel;
