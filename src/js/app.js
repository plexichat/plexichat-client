/**
 * Plexichat Web Client - Main Application
 * Orchestrates all modules and handles initialization
 */

import { parseSuiteHash } from './suite/shared/navigation.js';

// Console easter egg / branding banner
console.log(
  "%c██████╗ ██╗     ███████╗██╗  ██╗██╗ ██████╗██╗  ██╗ █████╗ ████████╗\n" +
  "%c██╔══██╗██║     ██╔════╝╚██╗██╔╝██║██╔════╝██║  ██║██╔══██╗╚══██╔══╝\n" +
  "%c██████╔╝██║     █████╗   ╚███╔╝ ██║██║     ███████║███████║   ██║   \n" +
  "%c██╔═══╝ ██║     ██╔══╝   ██╔██╗ ██║██║     ██╔══██║██╔══██║   ██║   \n" +
  "%c██║     ███████╗███████╗██╔╝ ██╗██║╚██████╗██║  ██║██║  ██║   ██║   \n" +
  "%c╚═╝     ╚══════╝╚══════╝╚═╝  ╚═╝╚═╝ ╚═════╝╚═╝  ╚═╝╚═╝  ╚═╝   ╚═╝   \n" +
  "%c                                                                       \n" +
  "%c  Plexichat " + (window.PLEXICHAT_VERSION || window.PLEXICHAT_CONFIG?.version || "unknown") + "\n" +
  "%c  Website: https://plexichat.com                                        \n" +
  "%c  Git Repo: https://gitlab.plexichat.com                                \n" +
  "%c                                                              ",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 12px; font-weight: bold;",
  "color: #4ade80; font-size: 12px;",
  "color: #4ade80; font-size: 6px;",
  "color: #ffffff; font-size: 14px; font-weight: bold;",
  "color: #8b8b8b; font-size: 11px;",
  "color: #8b8b8b; font-size: 11px;",
  "color: #4ade80; font-size: 6px;"
);

// Read the early Suite deep-link snapshot only while it is still valid. The
// launcher marks it consumed after its first route decision so delayed chat
// bootstrap cannot resurrect a route the user has already changed or closed.
function getInitialSuiteHash() {
  if (window.PLEXISUITE_INITIAL_HASH_CONSUMED) return '';
  return window.PLEXISUITE_INITIAL_HASH || window.location.hash;
}

/**
 * Show a prominent, dismissible banner when the server is running on a
 * provisional/test license (used by the CI self-test pipeline). The banner is
 * purely informational and is never displayed for a real license.
 */
async function showProvisionalLicenseBanner() {
  try {
    const res = await fetch("/api/v1/public/license/info", { credentials: "include" });
    if (!res.ok) return;
    const info = await res.json();
    if (!info || !info.provisional) return;

    const existing = document.getElementById("provisional-license-banner");
    if (existing) return;

    const banner = document.createElement("div");
    banner.id = "provisional-license-banner";
    banner.className = "provisional-license-banner";
    banner.setAttribute("role", "alert");

    const text = document.createElement("span");
    text.className = "provisional-license-banner__text";
    text.textContent = "RUNNING ON PROVISIONAL TEST LICENSE — NOT FOR PRODUCTION USE";

    const close = document.createElement("button");
    close.className = "provisional-license-banner__close";
    close.setAttribute("aria-label", "Dismiss banner");
    close.textContent = "×";
    close.addEventListener("click", () => banner.remove());

    banner.appendChild(text);
    banner.appendChild(close);
    document.body.insertBefore(banner, document.body.firstChild);
    document.body.classList.add("has-provisional-banner");
  } catch {
    // Non-fatal: a missing/blocked endpoint simply means no banner.
  }
}

if (!window.PLEXICHAT_APP_READY) {
  window.PLEXICHAT_APP_READY = true;
  window.PLEXICHAT_APP_BOOTSTRAPPED = false;
  // M4: init() performed bare awaits (API bootstrap, auth check, cached
  // reads) whose rejections surfaced as unhandledrejection, leaving a
  // partially-initialized UI. Route every failure through the same
  // bootstrap-error surface the essentials path uses.
  document.addEventListener("DOMContentLoaded", () => {
    Promise.resolve(init()).catch((err) => {
      console.error("Application bootstrap failed:", err);
      window.PLEXICHAT_APP_BOOTSTRAP_ERROR =
        err?.message || "Application failed to initialize";
      if (typeof showBootstrapError === "function") {
        try {
          showBootstrapError(window.PLEXICHAT_APP_BOOTSTRAP_ERROR);
        } catch {
          // Error surface itself failed; the console entry above is the
          // last resort.
        }
      }
    });
  });
}

// Global error surface. There was no window 'error' or 'unhandledrejection'
// listener anywhere in the client, which is why several failures presented as
// silence rather than as an error: the message-list pagination latch stayed
// engaged forever after one rejected fetch, and a batch of clipboard writes
// reported success while their promises rejected. Both are now caught here.
if (!window.PLEXICHAT_GLOBAL_ERRORS_BOUND) {
  window.PLEXICHAT_GLOBAL_ERRORS_BOUND = true;

  window.addEventListener("error", (event) => {
    console.error("Uncaught error:", event.error || event.message);
  });

  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    // Re-thrown control-flow sentinels are not failures worth reporting.
    if (reason && typeof reason === "object" && reason.__silent === true) return;
    console.error("Unhandled promise rejection:", reason);
    const message =
      (reason && (reason.message || reason.error_description)) ||
      (typeof reason === "string" ? reason : null);
    if (message && typeof window.showToast === "function") {
      try {
        window.showToast(`Something went wrong: ${message}`, "error");
      } catch {
        // The toast surface may itself be the thing that is broken.
      }
    }
  });
}

// Global typing shims to prevent ReferenceError from breaking UI wiring.
if (typeof window.sendTypingIndicator !== "function") {
  window.sendTypingIndicator = function sendTypingIndicatorShim() {
    if (
      window.MessageState &&
      typeof window.MessageState.sendTypingIndicator === "function"
    ) {
      window.MessageState.sendTypingIndicator();
    }
  };
}
if (typeof window.stopTypingIndicator !== "function") {
  window.stopTypingIndicator = function stopTypingIndicatorShim() {
    if (
      window.MessageState &&
      typeof window.MessageState.stopTypingIndicator === "function"
    ) {
      window.MessageState.stopTypingIndicator();
    }
  };
}

function resetPollComposerDefaults() {
  const pollOptionsList = document.getElementById("poll-options");
  if (pollOptionsList) {
    pollOptionsList.innerHTML = "";
    for (let i = 0; i < 2; i += 1) {
      const row = document.createElement("div");
      row.className = "poll-option-row";
      const input = document.createElement("input");
      input.type = "text";
      input.className = "form-input poll-option-input";
      input.maxLength = 120;
      input.placeholder = `Option ${i + 1}`;
      row.appendChild(input);
      pollOptionsList.appendChild(row);
    }
  }

  const pollError = document.getElementById("create-poll-error");
  if (pollError) pollError.textContent = "";

  const pollQuestion = document.getElementById("poll-question");
  if (pollQuestion) pollQuestion.value = "";

  const pollMessage = document.getElementById("poll-message");
  if (pollMessage) pollMessage.value = "";
}

function openPollComposerGlobal() {
  if (!window.AppState?.currentChannel) {
    if (typeof window.showToast === "function")
      window.showToast("Select a channel first", "error");
    return;
  }
  resetPollComposerDefaults();
  if (typeof window.openModal === "function")
    window.openModal("create-poll-modal");
}

async function init() {
  window.loadSavedTheme();

  // --- Static-host authentication bootstrap ---
  // The login page stores the server URL in localStorage and, on success,
  // stores the returned bearer token via PlexiAPI._setAccessToken (kept in
  // sessionStorage with an in-memory copy). The API layer attaches it as the
  // Authorization header on every credentialed fetch. The backend also sets
  // an HttpOnly ``plexichat_token`` cookie (readable only by the server) as
  // a resilient fallback; ``credentials: "include"`` keeps that path alive.
  // Priority: config.js serverUrl > localStorage > default
  const cfg = window.PLEXICHAT_CONFIG || {};
  const configUrl = (cfg.serverUrl || "").trim();
  let savedServerUrl = "";
  try {
    savedServerUrl = localStorage.getItem("plexichat_server_url") || "";
  } catch {
    // The API facade's same-origin fallback remains usable.
  }
  const savedApiUrl = configUrl ||
    savedServerUrl ||
    window.PLEXICHAT_DEFAULT_SERVER ||
    window.location.origin;
  if (!window.PLEXICHAT_API_READY) {
    // Only call init() here if the IIFE in api.js didn't already do so
    // (it will have run if a #plexichat-config element was present).
    // The current origin is the correct static-client fallback: local Vite
    // and production reverse proxies both expose the API at /api/v1.
    window.PLEXICHAT_API_READY = PlexiAPI.init(savedApiUrl, null);
  }
  await window.PLEXICHAT_API_READY;

  // Verify the session token is still valid before rendering anything.
  // If not authenticated, bounce to login immediately.
  const authed = await PlexiAPI.isAuthenticated();
  if (!authed) {
    const loginPage = "/";
    if (window.location.pathname !== loginPage) {
      window.location.href = loginPage;
    }
    return;
  }
  // --- End session init ---

  // Load system capabilities (colors, limits) early
  window.loadServerCapabilities();

  // Surface a prominent banner when running on a provisional/test license
  // (CI self-test pipeline). Never shown for real licenses.
  showProvisionalLicenseBanner();

  // Check for HTTP connection and show warning
  checkHttpConnection();

  // Initialize DB and API concurrently
  const dbPromise = window.initDB().catch((err) =>
    console.warn("IndexedDB not available:", err),
  );
  const apiInitPromise = window.PLEXICHAT_API_READY || Promise.resolve();

  // Setup UI components immediately
  window.setupModalCloseHandlers();
  ContextMenu.init();
  EmojiPicker.init();
  if (window.StickerPicker) StickerPicker.init();
  if (window.NotificationManager) NotificationManager.init().catch(err => console.error('NotificationManager init failed:', err));
  setupEventListeners();

  // Artifacts pane: wire controls and scope tracking.
  if (typeof window.ArtifactsPane === "object" && typeof window.ArtifactsPane.init === "function") {
    window.ArtifactsPane.init();
  }

  // Artifact code/text editor: expose window.openArtifactEditor / ForAttachment.
  if (typeof window.ArtifactEditor !== "undefined" && typeof window.ArtifactEditor.init === "function") {
    window.ArtifactEditor.init();
  }

  // Standalone-capable artifact adapters: expose the legacy globals used by
  // both the artifacts pane and the PlexiSuite launcher. Their modal behavior
  // remains unchanged; the suite launcher only selects an artifact before
  // handing it to the existing manager.
  if (typeof window.PlexiscribeManager !== "undefined" && typeof window.PlexiscribeManager.init === "function") {
    window.PlexiscribeManager.init();
  }
  if (typeof window.PlexiscriptManager !== "undefined" && typeof window.PlexiscriptManager.init === "function") {
    window.PlexiscriptManager.init();
  }
  if (typeof window.WhiteboardManager !== "undefined" && typeof window.WhiteboardManager.init === "function") {
    window.WhiteboardManager.init();
  }

  // Show skeleton loading states while waiting for data
  const channelList = document.getElementById('channel-list');
  const membersList = document.getElementById('members-list');
  const messagesList = document.getElementById('messages-list');

  if (channelList) channelList.innerHTML = window.renderSkeletonChannels(5);
  if (membersList) membersList.innerHTML = window.renderSkeletonMembers(8);
  if (messagesList) messagesList.innerHTML = `<div class="welcome-screen"><div class="welcome-icon"><i class="ph ph-sparkle"></i></div><h2>Welcome to Plexichat</h2><p>Pick up a DM, create a server, or invite friends to start chatting.</p></div>`;
  // Don't replace user-panel with skeleton — it destroys the child elements
  // that updateUserPanel() needs (user-avatar, username-display, etc.).
  // Just leave the original HTML in place (it already says "Loading...").

  // Wait for core infrastructure
  await Promise.all([dbPromise, apiInitPromise]);

  // Load cached data for instant UI. These are warmers — an IndexedDB
  // hiccup must not kill boot (M4), so each read degrades to its empty
  // default and the network loads below remain authoritative.
  const [cachedServers, cachedUser, cachedRelationships] = await Promise.all([
    window.getCachedServers().catch(() => []),
    window.getCachedUser("current").catch(() => null),
    window.getCachedRelationships().catch(() => []),
  ]);

  if (cachedServers.length > 0) {
    AppState.servers = cachedServers;
    window.renderServerList();
  }

  if (cachedUser && cachedUser.username && cachedUser._actualId) {
    AppState.currentUser = { ...cachedUser, id: cachedUser._actualId };
    reconcileUserScopedCache(cachedUser._actualId);
    updateUserPanel();
    // Init cache-at-rest crypto with the session token so cached messages
    // are always encrypted. Bearer sessions provide a token; token-less
    // (storage-blocked) sessions have none and fail loudly rather than run
    // a plaintext cache.
    if (window.PlexiCrypto) {
      PlexiCrypto.init(
        AppState.currentUser.id,
        window.PlexiAPI?.getToken?.() || null,
      );
    }

    if (AppState.currentUser.force_username_change) {
      window.showForceUsernameChangeModal();
    }
  }

  const createPollForm = document.getElementById("create-poll-form");
  const pollOptionsList = document.getElementById("poll-options");
  const pollAddOptionBtn = document.getElementById("poll-add-option-btn");
  const pollError = document.getElementById("create-poll-error");

  const addPollOptionRow = () => {
    if (!pollOptionsList) return;
    const currentCount =
      pollOptionsList.querySelectorAll(".poll-option-row").length;
    if (currentCount >= 10) {
      if (typeof showToast === "function")
        window.showToast("Maximum of 10 options", "info");
      return;
    }
    const row = document.createElement("div");
    row.className = "poll-option-row";
    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-input poll-option-input";
    input.maxLength = 120;
    input.placeholder = `Option ${currentCount + 1}`;
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn poll-option-remove";
    removeBtn.innerHTML = "&times;";
    removeBtn.addEventListener("click", () => {
      row.remove();
      const rows = pollOptionsList.querySelectorAll(".poll-option-row");
      rows.forEach((r, idx) => {
        const inputEl = r.querySelector("input");
        if (inputEl && !inputEl.value)
          inputEl.placeholder = `Option ${idx + 1}`;
      });
    });
    row.appendChild(input);
    row.appendChild(removeBtn);
    pollOptionsList.appendChild(row);
    input.focus();
  };

  pollAddOptionBtn?.addEventListener("click", addPollOptionRow);

  createPollForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!AppState.currentChannel) {
      window.showToast("Select a channel first", "error");
      return;
    }
    if (AppState.currentChannel?.channel_type === "notes") {
      window.showToast("Polls are not supported in notes", "error");
      return;
    }

    if (pollError) pollError.textContent = "";
    const message = document.getElementById("poll-message")?.value.trim() || "";
    const question =
      document.getElementById("poll-question")?.value.trim() || "";
    const durationValue =
      document.getElementById("poll-duration")?.value.trim() || "";
    const resultsVisibility =
      document.getElementById("poll-results-visibility")?.value || "always";
    const allowMultiple =
      document.getElementById("poll-multiple")?.checked || false;
    const options = Array.from(
      pollOptionsList?.querySelectorAll(".poll-option-input") || [],
    )
      .map((input) => input.value.trim())
      .filter(Boolean);

    if (!question) {
      if (pollError) pollError.textContent = "Question is required";
      return;
    }
    if (options.length < 2) {
      if (pollError) pollError.textContent = "Add at least 2 options";
      return;
    }

    let durationHours = null;
    if (durationValue) {
      const parsed = Number(durationValue);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 168) {
        if (pollError)
          pollError.textContent = "Duration must be between 1 and 168 hours";
        return;
      }
      durationHours = parsed;
    }

    const poll = {
      question,
      options,
      allow_multiple_choice: allowMultiple,
      results_visibility: resultsVisibility,
    };
    if (durationHours) poll.duration_hours = durationHours;

    await window.sendMessage(message, AppState.replyingTo?.id || null, null, poll);
    window.closeModal("create-poll-modal");
  });

  if (cachedRelationships && cachedRelationships.length > 0) {
    AppState.relationships = cachedRelationships;
    if (typeof renderFriendsList === "function") window.renderFriendsList();
  }

  // Connect WebSocket early in background - it handles its own auth
  WebSocketManager.setupVisibilityHandler();
  WebSocketManager.connect();

  // Now start the essential network tasks in parallel
  // We only truly NEED current user and servers to start the app
  const userPromise = loadCurrentUser();
  const serversPromise = window.loadServers();

  // These can happen in background
  const relationshipsPromise = window.loadRelationships();
  const settingsPromise =
    typeof loadCloudSettings === "function"
      ? loadCloudSettings()
      : Promise.resolve();

  // Wait for ONLY the absolute essentials before routing
  // This allows the user to see their last chat MUCH faster
  const essentialResults = await Promise.allSettled([userPromise, serversPromise]);
  const essentialFailure = essentialResults.find((result) => result.status === "rejected");
  if (essentialFailure) {
    const reason = essentialFailure.reason?.message || "Required application data failed to load";
    window.PLEXICHAT_APP_BOOTSTRAP_ERROR = reason;
    console.error("Essential application startup failed:", essentialFailure.reason);
    showBootstrapError(reason);
    return;
  }

  // Handle the chat route only when the URL is not opening a PlexiSuite app.
  // Chat startup otherwise pushes /app and overwrites the Suite history entry
  // before the launcher can manage its own app context.
  const currentSuiteRoute = parseSuiteHash();
  const initialSuiteRoute = parseSuiteHash(getInitialSuiteHash());
  // Only use the captured route if bootstrap cleared the hash. An explicit
  // non-Suite hash (including an unknown app id) must not be overridden by a
  // stale initial deep link.
  const shouldPreserveSuiteRoute = currentSuiteRoute
    || (!window.location.hash && initialSuiteRoute);
  const routingPromise = shouldPreserveSuiteRoute
    ? Promise.resolve()
    : handleInitialRoute();

  // Wait for other background tasks to settle without blocking UI
  Promise.allSettled([
    relationshipsPromise,
    settingsPromise,
    routingPromise,
  ]).then((results) => {
    const routingResult = results[2];
    if (routingResult.status === "rejected") {
      const reason = routingResult.reason?.message || "Initial route failed";
      window.PLEXICHAT_APP_BOOTSTRAP_ERROR = reason;
      console.error("Initial route failed:", routingResult.reason);
      showBootstrapError();
      return;
    }
    // Mark the shell ready only after the initial route has completed. E2E
    // fixtures and integrations use this stable signal instead of guessing
    // from the URL while a previous bootstrap can still mutate history.
    window.PLEXICHAT_APP_BOOTSTRAPPED = true;

    // Start status polling after essentials are loaded
    startStatusPolling();

    // non-essential tasks can happen after UI is ready
    const backgroundTasks = [
      PlexiAPI.negotiateVersion(),
      typeof refreshUnreadCounts === "function"
        ? window.refreshUnreadCounts()
        : Promise.resolve(),
    ];
    Promise.allSettled(backgroundTasks);
  });
}

/**
 * Replace the chat surface with a recoverable startup error instead of
 * leaving the shell permanently stuck in a loading state.
 */
function showBootstrapError() {
  const mainContent = document.querySelector(".main-content");
  if (!mainContent || document.getElementById("app-bootstrap-error")) return;

  // Tears down any mounted Suite shell before replacing the chat surface so a
  // half-open Suite UI does not linger under the error state.
  if (typeof closeSuiteShell === "function") {
    try {
      window.closeSuiteShell(false);
    } catch (err) {
      console.error("Failed to close Suite shell on bootstrap error:", err);
    }
  }

  const state = document.createElement("section");
  state.id = "app-bootstrap-error";
  state.className = "empty-state app-bootstrap-error";
  state.setAttribute("role", "alert");

  const heading = document.createElement("h2");
  heading.textContent = "Plexichat could not finish loading";
  const message = document.createElement("p");
  message.textContent = "Check your connection and try again. Your session has not been changed.";
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "btn btn-primary";
  retry.textContent = "Retry";
  retry.addEventListener("click", () => window.location.reload());

  state.append(heading, message, retry);
  mainContent.replaceChildren(state);
}

/**
 * Check if the connection is using HTTP and show a warning
 */
function checkHttpConnection() {
  // Skip warning for localhost (development)
  const isLocalhost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "::1";

  // Check if already dismissed this session
  const dismissed = sessionStorage.getItem("http-warning-dismissed");

  if (window.location.protocol === "http:" && !isLocalhost && !dismissed) {
    showHttpWarningModal();
  }
}

function showHttpWarningModal() {
  const modal = document.createElement("div");
  modal.id = "http-warning-modal";
  modal.className = "modal";
  modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-warning">
            <div class="modal-header">
                <h2><i class="ph ph-warning"></i> Insecure Connection</h2>
            </div>
            <div class="modal-body">
                <p class="http-warning-title">You are connected using HTTP</p>
                <p class="http-warning-danger">This means that all your data is sent UNENCRYPTED</p>
                <ul class="http-warning-list">
                    <li>Your messages can be read by others on the network</li>
                    <li>Your login credentials may be intercepted</li>
                    <li>Voice and video features will not work</li>
                </ul>
                <p class="http-warning-recommendation">For secure communication, please use HTTPS.</p>
            </div>
            <div class="modal-actions">
                <button class="btn btn-secondary" id="http-warning-continue">Continue Anyway</button>
            </div>
        </div>
    `;
  document.body.appendChild(modal);

  modal
    .querySelector("#http-warning-continue")
    .addEventListener("click", () => {
      sessionStorage.setItem("http-warning-dismissed", "true");
      modal.remove();
    });
}

var statusPollInterval = window.statusPollInterval || null;
window.statusPollInterval = statusPollInterval;
let statusPollRate = 60000; // 60 seconds normal
let wsConnected = false; // Track WebSocket connection state

/**
 * Handle initial route from URL for deep linking support
 */
async function handleInitialRoute() {
  const initialRoute = window.PLEXICHAT_INITIAL_ROUTE || {};
  const path = initialRoute.path || window.location.pathname;
  const route = { ...initialRoute };
  const serverChannelMatch = path.match(/^\/app\/servers\/([^/]+)\/channels\/([^/]+)/);
  const dmMatch = path.match(/^\/app\/dms\/([^/]+)/);
  if (serverChannelMatch) {
    route.server_id ||= decodeURIComponent(serverChannelMatch[1]);
    route.channel_id ||= decodeURIComponent(serverChannelMatch[2]);
  } else if (dmMatch) {
    route.channel_id ||= decodeURIComponent(dmMatch[1]);
  }

  // Check for URL parameters (e.g., add_friend from QR code)
  const urlParams = new URLSearchParams(window.location.search);
  const addFriendId = urlParams.get("add_friend");
  const inviteCode = urlParams.get("invite");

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

/**
 * Clear browser-scoped conversation caches when a different user logs in on
 * this browser. These keys are not synced from the server, so without this a
 * new account inherits the previous user's channel IDs (e.g. their notes/DM
 * channels) and prefetches them, causing spurious 404s.
 * @param {string|number} userId - The authenticated user's ID
 */
function reconcileUserScopedCache(userId) {
  if (userId == null) return;
  try {
    const key = "plexichat-active-user-id";
    const previous = localStorage.getItem(key);
    if (previous !== null && String(previous) !== String(userId)) {
      [
        "plexichat-recent-dms",
        "plexichat-last-channel-id",
        "plexichat-last-dm",
        "plexichat-fixed-dm-id",
      ].forEach((k) => localStorage.removeItem(k));
      console.log(
        "[reconcileUserScopedCache] User changed; cleared stale conversation caches",
      );
    }
    localStorage.setItem(key, String(userId));
  } catch {
    /* localStorage unavailable */
  }
}

/**
 * Helper to auto-open last conversation or fixed DM based on settings
 * @param {boolean} onlyDMs - If true, only restore DM channels (used when clicking Home)
 */
async function autoOpenLastChat(onlyDMs = false) {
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

  // Prioritize keys based on mode
  let lastChannelId = localStorage.getItem("plexichat-last-channel-id");
  if (onlyDMs) {
    lastChannelId = localStorage.getItem("plexichat-last-dm");
  }

  const dmBehavior =
    localStorage.getItem("plexichat-default-dm-behavior") || "last";
  const fixedDmId = localStorage.getItem("plexichat-fixed-dm-id");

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

function startStatusPolling() {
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
  statusPollInterval = setInterval(pollServerStatus, statusPollRate);
  window.statusPollInterval = statusPollInterval;
}

/**
 * Stop the status poll loop and release its interval. Safe to call
 * repeatedly (idempotent) and from anywhere — used by logout cleanup
 * and the visibility-change handler.
 */
function stopStatusPolling() {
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
function onWebSocketStateChange(connected) {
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

async function pollServerStatus() {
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

function showServerStatusNotice(status) {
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

function hideServerStatusNotice() {
  const modal = document.getElementById("server-shutdown-modal");
  const detailsEl = document.getElementById("shutdown-details");

  if (detailsEl) {
    detailsEl.textContent = "";
  }
  if (modal) {
    modal.classList.add("hidden");
  }
}

async function loadCurrentUser() {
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

async function updateUserPanel() {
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
  if (username) username.textContent = AppState.currentUser.username;

  // Get preferred connected status from localStorage (set by user in settings)
  const preferredStatus =
    localStorage.getItem("plexichat-connected-status") || "online";
  const displayStatus =
    preferredStatus === "invisible" ? "offline" : preferredStatus;

  // Set status immediately from preference (don't wait for API)
  if (status) {
    status.textContent = formatUserStatus(displayStatus);
  }
  if (presenceDot) {
    presenceDot.className = `presence-dot ${displayStatus}`;
  }
  AppState.currentUserStatus = preferredStatus;
}

function formatUserStatus(status) {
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
function showStatusMenu(e) {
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

async function setUserStatus(status) {
  const result = await PlexiAPI.updatePresence(status);
  if (result.error) {
    window.showToast("Failed to update status: " + result.error.message, "error");
    return;
  }

  // Persist the chosen status and keep state in sync
  localStorage.setItem("plexichat-connected-status", status);
  AppState.currentUserStatus = status;

  if (typeof WebSocketManager !== "undefined" && WebSocketManager.isConnected?.()) {
    WebSocketManager.updatePresence(status);
  }

  // Update UI (scrub "invisible" for display, keep the real value in state)
  const statusDisplay = document.getElementById("status-display");
  const presenceDot = document.getElementById("user-presence-dot");
  const displayStatus = status === "invisible" ? "offline" : status;

  if (statusDisplay) statusDisplay.textContent = formatUserStatus(displayStatus);
  if (presenceDot) presenceDot.className = `presence-dot ${displayStatus}`;

  window.showToast("Status updated", "success");
}

function setupEventListeners() {
  // M2: this runs document-level addEventListener (global keyboard
  // shortcuts); re-running it after a reconnect/resume doubled every
  // handler, so shortcuts fired N times. Bind once per page load.
  if (window.__plexiAppListenersBound) return;
  window.__plexiAppListenersBound = true;
  console.log("Setting up event listeners...");

  // Robust handling for the message input "+" button
  const specialBtn = document.getElementById("special-create-btn");
  if (specialBtn) {
    console.log("Plus button found, adding robust listeners");
    const handlePlus = (e) => {
      console.log("Plus button trigger:", e.type);
      e.preventDefault();
      e.stopPropagation();

      if (
        typeof window.ContextMenu === "undefined" ||
        !window.ContextMenu.show
      ) {
        console.warn("ContextMenu not ready, falling back to direct poll open");
        openPollComposerGlobal();
        return;
      }

      const rect = specialBtn.getBoundingClientRect();
      window.ContextMenu.show(rect.left, rect.top - 10, [
        {
          label: "Create Poll",
          icon: "chart-bar",
          action: "poll",
          handler: () => openPollComposerGlobal(),
        },
        {
          label: "Attach File",
          icon: "paperclip",
          action: "attach",
          handler: () => document.getElementById("attach-btn")?.click(),
        },
      ]);

      // Adjust ContextMenu position to be above the button
      const menuEl = document.getElementById("context-menu");
      if (menuEl) {
        setTimeout(() => {
          const height = menuEl.offsetHeight || 120;
          menuEl.style.top = `${rect.top - height - 12}px`;
          menuEl.style.left = `${rect.left}px`;
          console.log("Menu positioned above button");
        }, 0);
      }
    };

    // Use mousedown for faster response than click
    specialBtn.addEventListener("mousedown", handlePlus);
    // Also keep pointerdown for touch devices
    specialBtn.addEventListener("pointerdown", handlePlus);
    // Intercept click to prevent any other behaviors
    specialBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  } else {
    console.error("Plus button (#special-create-btn) not found in DOM!");
  }

  document.getElementById("add-server-btn")?.addEventListener("click", () => {
    window.openModal("add-server-modal");
  });

  document
    .getElementById("back-to-add-server")
    ?.addEventListener("click", () => {
      window.closeModal("create-server-modal");
      window.openModal("add-server-modal");
    });

  document
    .getElementById("back-to-add-server-join")
    ?.addEventListener("click", () => {
      window.closeModal("join-server-modal");
      window.openModal("add-server-modal");
    });

  document
    .getElementById("create-server-option")
    ?.addEventListener("click", () => {
      window.closeModal("add-server-modal");
      window.openModal("create-server-modal");
    });

  document
    .getElementById("join-server-option")
    ?.addEventListener("click", () => {
      window.closeModal("add-server-modal");
      window.openModal("join-server-modal");
    });

  document
    .getElementById("create-server-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("server-name").value.trim();
      const description = document
        .getElementById("server-description")
        .value.trim();
      const templateInput = document.querySelector(
        'input[name="server-template"]:checked',
      );
      const template = templateInput ? templateInput.value : "blank";
      const error = document.getElementById("create-server-error");
      const submitBtn = e.target.querySelector('button[type="submit"]');

      if (!name) {
        error.textContent = "Server name is required";
        return;
      }

      // Prevent double-click/spam by disabling button
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.dataset.originalText = 'Create';
        submitBtn.innerHTML = window.renderSpinner('sm') + ' Creating...';
      }

      try {
        const result = await window.createServer(name, description || null, template);
        if (result) {
          window.closeModal("create-server-modal");
          // Reset form including template selection
          e.target.reset();
        }
      } finally {
        // Re-enable button
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = submitBtn.dataset.originalText || 'Create';
        }
      }
    });

  document
    .getElementById("join-server-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = document.getElementById("invite-code").value.trim();
      const error = document.getElementById("join-server-error");

      if (!code) {
        error.textContent = "Invite code is required";
        return;
      }

      const result = await window.joinServer(code);
      if (result) {
        window.closeModal("join-server-modal");
      }
    });

  document
    .getElementById("create-channel-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const name = document.getElementById("channel-name").value.trim();
      const type = document.getElementById("channel-type").value;
      const topic = document.getElementById("channel-topic").value.trim();
      const slowmode = parseInt(
        document.getElementById("channel-slowmode")?.value || "0",
      );
      const receiptsEnabled =
        document.getElementById("channel-receipts")?.checked !== false;
      const error = document.getElementById("create-channel-error");
      const editId = form.dataset.editId;

      if (!name) {
        error.textContent = "Channel name is required";
        return;
      }

      if (!AppState.currentServer) {
        error.textContent = "No server selected";
        return;
      }

      let result;
      if (editId) {
        result = await window.updateChannel(editId, {
          name,
          topic: topic || null,
          slowmode_seconds: slowmode,
          read_receipts_enabled: receiptsEnabled,
        });
      } else {
        result = await window.createChannel(
          AppState.currentServer.id,
          name,
          type,
          topic || null,
          slowmode,
          receiptsEnabled,
        );
      }

      if (result) {
        window.closeModal("create-channel-modal");
      }
    });

  const TEXTUAL_CHANNEL_TYPES = new Set(["text", "announcement"]);

  window.syncCreateChannelForm = () => {
    const channelType = document.getElementById("channel-type");
    const selectedType = channelType?.value || "text";
    const topicGroup = document
      .getElementById("channel-topic")
      ?.closest(".form-group");
    const slowmodeGroup = document
      .getElementById("channel-slowmode")
      ?.closest(".form-group");
    const receiptsGroup = document.getElementById("channel-receipts-group");
    const namePrefix = document.querySelector(
      "#create-channel-form .input-prefix",
    );
    const nameInput = document.getElementById("channel-name");
    const isTextual = TEXTUAL_CHANNEL_TYPES.has(selectedType);

    topicGroup?.classList.toggle("hidden", selectedType === "voice");
    slowmodeGroup?.classList.toggle("hidden", !isTextual);
    if (receiptsGroup) {
      if (isTextual) {
        receiptsGroup.classList.remove("hidden");
      } else {
        receiptsGroup.classList.add("hidden");
        const receiptsCheckbox = document.getElementById("channel-receipts");
        if (receiptsCheckbox) {
          receiptsCheckbox.checked = false;
        }
      }
    }
    if (namePrefix) {
      namePrefix.innerHTML = isTextual ? '<i class="ph ph-hash"></i>' : '<i class="ph ph-speaker-high"></i>';
    }
    if (nameInput) {
      if (selectedType === "voice") {
        nameInput.placeholder = "General";
      } else if (selectedType === "stage") {
        nameInput.placeholder = "Town Hall";
      } else if (selectedType === "announcement") {
        nameInput.placeholder = "announcements";
      } else {
        nameInput.placeholder = "new-channel";
      }
    }
  };

  window.resetCreateChannelModal = () => {
    const form = document.getElementById("create-channel-form");
    form?.reset();
    if (form) {
      delete form.dataset.editId;
    }

    const title = document.querySelector("#create-channel-modal h2");
    if (title) {
      title.textContent = "Create Channel";
    }

    const submitButton = document.getElementById("submit-channel-btn");
    if (submitButton) {
      submitButton.textContent = "Create Channel";
    }

    const typeField = document.getElementById("channel-type");
    if (typeField) {
      typeField.disabled = false;
      typeField.value = "text";
    }

    const slowmodeField = document.getElementById("channel-slowmode");
    if (slowmodeField) {
      slowmodeField.value = "0";
    }

    const receiptsCheckbox = document.getElementById("channel-receipts");
    if (receiptsCheckbox) {
      receiptsCheckbox.checked = true;
    }

    const error = document.getElementById("create-channel-error");
    if (error) {
      error.textContent = "";
    }

    window.syncCreateChannelForm?.();
  };

  window.openCreateChannelModal = () => {
    window.resetCreateChannelModal?.();
    window.openModal("create-channel-modal");
  };

  document.getElementById("channel-type")?.addEventListener("change", () => {
    window.syncCreateChannelForm?.();
  });
  window.resetCreateChannelModal?.();

  document
    .getElementById("add-friend-form")
    ?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const identifier = document
        .getElementById("friend-identifier")
        .value.trim();
      const message = document.getElementById("friend-message").value.trim();
      const error = document.getElementById("add-friend-error");

      if (!identifier) {
        error.textContent = "User ID is required";
        return;
      }

      await window.sendFriendRequest(identifier, message || null);
      window.closeModal("add-friend-modal");
    });

  const messageForm = document.getElementById("message-form");
  const messageInput = document.getElementById("message-input");

  // In-flight guard for the composer. Enter is mapped to
  // messageForm.requestSubmit(), and the textarea used to be cleared only
  // after the awaited round trip, so a fast double-Enter (or key auto-repeat,
  // or an IME commit) could post the same text twice. One flag plus a
  // disabled/aria-busy submit button closes that window.
  let composerSendInFlight = false;
  const composerSubmitButton = messageForm?.querySelector(
    'button[type="submit"], .send-btn',
  );

  function setComposerBusy(isBusy) {
    if (composerSubmitButton) {
      composerSubmitButton.disabled = isBusy;
      composerSubmitButton.setAttribute("aria-busy", isBusy ? "true" : "false");
    }
    messageInput?.setAttribute("aria-busy", isBusy ? "true" : "false");
  }

  messageForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (composerSendInFlight) return;

    var content = messageInput.value.trim();
    const hasAttachments =
      AppState.pendingAttachments && AppState.pendingAttachments.length > 0;

    if (!content && !hasAttachments) return;

    composerSendInFlight = true;
    setComposerBusy(true);
    try {

    // Handle personal notes separately
    if (AppState.currentChannel?.channel_type === "notes") {
      const saved = await window.sendPersonalNote(content);
      // Keep the note draft when the save is refused, matching the message path.
      if (saved === null) return;
      messageInput.value = "";
      return;
    }

    const editId = messageInput.dataset.editId;

    if (editId) {
      const edited = await window.editMessage(editId, content);
      // Only drop the edit buffer when the server accepted the edit. On
      // failure the text stays in the box so it can be retried.
      if (edited !== null) {
        messageInput.value = "";
        delete messageInput.dataset.editId;
      }
    } else {
      // Upload attachments in parallel if any
      if (hasAttachments) {
        const uploadPromises = AppState.pendingAttachments.map(async (file) => {
          try {
            const result = await PlexiAPI.uploadAttachment(
              AppState.currentChannel.id,
              file,
            );
            if (result.error) {
              window.showToast(
                `Failed to upload ${file.name}: ${result.error.message}`,
                "error",
              );
              return null;
            }
            return { file, result };
          } catch {
            window.showToast(`Upload error for ${file.name}`, "error");
            return null;
          }
        });

        // Show inline loading indicator for uploads
        const uploadStatus = document.getElementById('attachment-upload-status') || (() => {
          const el = document.createElement('div');
          el.id = 'attachment-upload-status';
          el.className = 'inline-loading';
          document.getElementById('attachment-preview-container')?.appendChild(el);
          return el;
        })();
        if (uploadStatus) uploadStatus.innerHTML = window.renderInlineLoading(`Uploading ${AppState.pendingAttachments.length} file(s)...`);
        const results = (await Promise.all(uploadPromises)).filter(
          (r) => r !== null,
        );

        if (results.length === 0) {
          // Every upload was refused. Keep the draft and the file queue so the
          // user can retry without re-picking the files.
          uploadStatus?.remove();
          return;
        }

        // Group all successful attachments into the message
        const attachments = results.map((res) => {
          const uploaded = res.result || res;
          return {
            filename: res.file.name,
            content_type: uploaded.content_type,
            size: uploaded.size,
            url: uploaded.url,
            hash: uploaded.hash,
            metadata: {
              file_id: uploaded.id,
              thumbnails: uploaded.thumbnails || null,
            },
          };
        });

        const sent = await window.sendMessage(
          content || "",
          AppState.replyingTo?.id || null,
          attachments,
        );
        // If the message itself failed after the uploads succeeded, leave
        // the draft and the attachment queue intact so a retry does not
        // re-upload the files.
        if (sent === null) {
          uploadStatus?.remove();
          return;
        }
        messageInput.value = "";
        AppState.pendingAttachments = [];
        clearAttachmentPreviews();
      } else if (content) {
        const sent = await window.sendMessage(
          content,
          AppState.replyingTo?.id || null,
        );
        // Leave the draft in the box on failure so it can be retried.
        if (sent === null) return;
        messageInput.value = "";
      }
    }
    } finally {
      // Runs on every exit path, including the early returns above, so the
      // composer can never be left permanently locked.
      composerSendInFlight = false;
      setComposerBusy(false);
    }
  });

  messageInput?.addEventListener("input", (e) => {
    // Auto-grow the textarea (Slack-style multi-line composer)
    if (typeof messageInput.style !== "undefined") {
      messageInput.style.height = "auto";
      messageInput.style.height = Math.min(messageInput.scrollHeight, 220) + "px";
    }
    // If input is empty, stop typing indicator
    if (!e.target.value.trim()) {
      if (typeof stopTypingIndicator === "function") {
        stopTypingIndicator();
      }
    } else {
      sendTypingIndicator();
    }
    // Check for @ mentions
    window.handleMentionInput(e.target);
  });



  // === Slash Command Autocomplete ===

  const SlashCommands = {
    commands: [
      { name: '/giphy', description: 'Search and share GIFs', category: 'fun' },
      { name: '/tenor', description: 'Search and share GIFs via Tenor', category: 'fun' },
      { name: '/spoiler', description: 'Send a message as a spoiler', category: 'formatting' },
      { name: '/me', description: 'Write in third person (emote action)', category: 'formatting' },
      { name: '/shrug', description: 'Send a shrug emoticon', category: 'fun' },
      { name: '/tableflip', description: 'Send a tableflip emoticon', category: 'fun' },
      { name: '/unflip', description: 'Send an unflip emoticon', category: 'fun' },
      { name: '/poll', description: 'Create a poll', category: 'interactive' },
      { name: '/request-bot', description: 'Request a bot be added to this server', category: 'bots' },
      { name: '/help', description: 'Show available commands', category: 'info' }
    ],
    isVisible: false,
    selectedIndex: -1,
    results: [],

    getFiltered(input) {
      if (!input || !input.startsWith('/')) return [];
      const query = input.slice(1).toLowerCase();
      return this.commands.filter(c => c.name.slice(1).startsWith(query)).slice(0, 8);
    },

    show(input, inputEl) {
      this.results = this.getFiltered(input);
      if (this.results.length === 0) { this.hide(); return; }

      let menu = document.getElementById('slash-command-menu');
      if (!menu) {
        menu = document.createElement('div');
        menu.id = 'slash-command-menu';
        menu.className = 'autocomplete-menu slash-command-menu';
        inputEl.parentElement.appendChild(menu);
      }

      this.isVisible = true;
      this.selectedIndex = 0;

      menu.innerHTML = this.results.map((cmd, i) =>
        '<div class="autocomplete-item' + (i === 0 ? ' selected' : '') + '" data-index="' + i + '">' +
          '<span class="slash-command-name">' + window.escapeHtml(cmd.name) + '</span>' +
          '<span class="slash-command-desc">' + window.escapeHtml(cmd.description) + '</span>' +
        '</div>'
      ).join('');

      menu.style.position = 'absolute';
      menu.style.bottom = '100%';
      menu.style.left = '0';
      menu.style.right = '0';
      menu.style.marginBottom = '4px';
      menu.classList.remove('hidden');

      menu.querySelectorAll('.autocomplete-item').forEach(function(item) {
        item.addEventListener('click', function() {
          var idx = parseInt(this.dataset.index);
          SlashCommands.confirmSelection(inputEl, idx);
        });
      });
    },

    hide() {
      this.isVisible = false;
      this.selectedIndex = -1;
      this.results = [];
      var menu = document.getElementById('slash-command-menu');
      if (menu) menu.classList.add('hidden');
    },

    selectNext() {
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex + 1) % this.results.length;
      this.updateSelection();
    },

    selectPrev() {
      if (this.results.length === 0) return;
      this.selectedIndex = (this.selectedIndex - 1 + this.results.length) % this.results.length;
      this.updateSelection();
    },

    updateSelection() {
      var menu = document.getElementById('slash-command-menu');
      if (!menu) return;
      menu.querySelectorAll('.autocomplete-item').forEach(function(item, i) {
        item.classList.toggle('selected', i === SlashCommands.selectedIndex);
      });
    },

    hasSelection() { return this.selectedIndex >= 0 && this.selectedIndex < this.results.length; },

    confirmSelection(inputEl, index) {
      var idx = (index !== undefined && index !== null) ? index : this.selectedIndex;
      if (idx < 0 || idx >= this.results.length) return;
      var cmd = this.results[idx];
      this.hide();

      if (cmd.name === '/poll') {
        document.getElementById('create-poll-btn')?.click();
        inputEl.value = '';
        return;
      }
      if (cmd.name === '/help') {
        var helpMsg = 'Available commands:\n' +
          SlashCommands.commands.map(function(c) { return '  ' + c.name + ' - ' + c.description; }).join('\n');
        window.showToast(helpMsg, 'info');
        inputEl.value = '';
        return;
      }
      if (cmd.name === '/request-bot') {
        if (AppState.currentServer) {
          window.openServerSettings(AppState.currentServer);
          var botTab = document.querySelector('[data-tab="bots"]');
          if (botTab) botTab.click();
        } else {
          window.showToast('You must be in a server to use this command', 'warning');
        }
        inputEl.value = '';
        return;
      }

      inputEl.value = cmd.name + ' ';
      inputEl.focus();
    },

    executeCommand(input) {
      var parts = input.split(' ');
      var cmdName = parts[0].toLowerCase();
      var cmd = this.commands.find(function(c) { return c.name === cmdName; });
      if (!cmd) return false;

      if (cmd.name === '/shrug') return '¯\\_(ツ)_/¯';
      if (cmd.name === '/tableflip') return '(╯°□°)╯︵ ┻━┻';
      if (cmd.name === '/unflip') return '┬─┬ノ( º□ºノ)';
      return false;
    }
  };

  // Add slash command menu CSS
  var style = document.createElement('style');
  style.textContent = '.slash-command-menu { position: absolute; bottom: 100%; left: 0; right: 0; background: var(--surface-2); border: 1px solid var(--border-color); border-radius: 8px; max-height: 240px; overflow-y: auto; z-index: 100; margin-bottom: 4px; } .slash-command-menu .autocomplete-item { display: flex; flex-direction: column; padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border-color); } .slash-command-menu .autocomplete-item:last-child { border: none; } .slash-command-menu .autocomplete-item.selected { background: var(--accent); color: white; } .slash-command-menu .slash-command-name { font-weight: 600; font-size: .95em; } .slash-command-menu .slash-command-desc { font-size: .8em; opacity: .7; }';
  document.head.appendChild(style);

  messageInput?.addEventListener("keydown", (e) => {
    // Handle slash command autocomplete navigation
    if (SlashCommands.isVisible) {
      if (e.key === "ArrowDown") { e.preventDefault(); SlashCommands.selectNext(); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); SlashCommands.selectPrev(); return; }
      if (e.key === "Tab" || e.key === "Enter") {
        if (SlashCommands.hasSelection()) { e.preventDefault(); SlashCommands.confirmSelection(messageInput); return; }
      }
      if (e.key === "Escape") { SlashCommands.hide(); return; }
    }
    // Handle mention autocomplete navigation
    if (MentionAutocomplete.isVisible) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        MentionAutocomplete.selectNext();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        MentionAutocomplete.selectPrev();
        return;
      }
      if (e.key === "Tab" || e.key === "Enter") {
        if (MentionAutocomplete.hasSelection()) {
          e.preventDefault();
          MentionAutocomplete.confirmSelection(messageInput);
          return;
        }
      }
      if (e.key === "Escape") {
        MentionAutocomplete.hide();
        return;
      }
    }

    // Enter sends, Shift+Enter inserts a newline (Slack-style composer)
    if (e.key === "Enter" && !e.shiftKey) {
      if (SlashCommands.isVisible || MentionAutocomplete.isVisible) return;
      e.preventDefault();
      if (messageForm) messageForm.requestSubmit();
      return;
    }

    if (e.key === "Escape") {
      if (AppState.editingMessage) {
        AppState.editingMessage = null;
        delete messageInput.dataset.editId;
        messageInput.value = "";
      }
      if (AppState.replyingTo) {
        window.clearReplyTo();
      }
    }
  });

  // Handle paste events for attachments
  messageInput?.addEventListener("paste", (e) => {
    const items = (e.clipboardData || e.originalEvent.clipboardData).items;
    let filesFound = false;

    for (const item of items) {
      if (item.kind === "file") {
        let file = item.getAsFile();
        if (file) {
          filesFound = true;

          if (!AppState.currentChannel) {
            window.showToast("Select a channel first", "error");
            continue;
          }

          // Improve generic name for pasted images
          if (file.name === "image.png" || !file.name) {
            const now = new Date();
            const timestamp = `${now.getHours()}${now.getMinutes()}${now.getSeconds()}`;
            const newName = `Pasted_Image_${timestamp}.png`;
            file = new File([file], newName, { type: file.type });
          }

          // Initialize pending attachments array
          if (!AppState.pendingAttachments) {
            AppState.pendingAttachments = [];
          }

          // Use dynamic max file size from user tier
          const maxSize = (AppState.maxFileSizeMB || 10) * 1024 * 1024;

          if (file.size > maxSize) {
            window.showToast(
              `${file.name} is too large (max ${AppState.maxFileSizeMB || 10}MB)`,
              "error",
            );
            continue;
          }

          // Add to pending attachments
          AppState.pendingAttachments.push(file);
        }
      }
    }

    if (filesFound) {
      renderAttachmentPreviews();
    }
  });

  // === Composer formatting toolbar (Markdown-first, Slack-style) ===
  const composerFmtButtons = document.querySelectorAll(".composer .fmt-btn");
  composerFmtButtons.forEach((btn) => {
    // On mouse, prevent the button from stealing focus from the textarea
    // so the caret/selection stays put (desktop).  We deliberately do
    // NOT preventDefault on touch — that would suppress the synthesized
    // click and break the button on mobile.  We re-focus below instead.
    btn.addEventListener("mousedown", (e) => {
      if (messageInput && e.cancelable) e.preventDefault();
    });

    btn.addEventListener("click", () => {
      const input = messageInput;
      if (!input) return;
      const fmt = btn.dataset.fmt;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      const selected = input.value.slice(start, end);
      let before, after, placeholder;

      switch (fmt) {
        case "bold":
          before = after = "**";
          placeholder = "bold text";
          break;
        case "italic":
          before = after = "*";
          placeholder = "italic text";
          break;
        case "strike":
          before = after = "~~";
          placeholder = "strikethrough";
          break;
        case "code":
          before = "```\n";
          after = "\n```";
          placeholder = "code";
          break;
        case "link": {
          let url = null;
          try {
            if (typeof window.prompt === "function") url = window.prompt("Link URL:", "https://");
          } catch {
            url = null;
          }
          const label = selected || "link text";
          if (url === null || url === "") {
            // prompt() is unreliable/blocked on many mobile browsers —
            // fall back to inserting a placeholder link with the URL
            // pre-selected so the user can type over it.
            const insertion = `[${label}](https://)`;
            input.focus();
            input.setRangeText(insertion, start, end, "end");
            const urlStart = start + label.length + 3;
            input.setSelectionRange(urlStart, urlStart + "https://".length);
            return;
          }
          input.focus();
          input.setRangeText(`[${label}](${url})`, start, end, "end");
          return;
        }
        case "ol":
        case "ul": {
          const lines = (selected || "item").split("\n");
          const marker = fmt === "ol" ? (i) => `${i + 1}. ` : () => "- ";
          const prefixed = lines
            .map((l, i) => marker(i) + (l || "item"))
            .join("\n");
          input.focus();
          input.setRangeText(prefixed, start, end, "end");
          return;
        }
        default:
          return;
      }

      const text = selected || placeholder;
      input.focus();
      input.setRangeText(before + text + after, start, end, "end");
      // Select the inner text so the user can type over it
      const selStart = start + before.length;
      const selEnd = selStart + text.length;
      input.setSelectionRange(selStart, selEnd);
    });
  });

  document.getElementById("copy-invite-btn")?.addEventListener("click", () => {
    const input = document.getElementById("invite-link");
    if (input) {
      window.copyToClipboard(input.value, "Invite link copied!");
    }
  });

  // Regenerate the invite when expiry/max-uses change so the settings shown
  // in this modal actually apply. Previously they were only read at creation
  // time, so a first-time user always got defaults and their selection took
  // effect on the NEXT invite.
  const regenerateInviteWithSettings = () => {
    if (AppState.currentInviteServerId) {
      window.createServerInvite(AppState.currentInviteServerId);
    } else if (AppState.currentChannel) {
      window.createChannelInvite(AppState.currentChannel.id);
    }
  };
  document
    .getElementById("invite-max-age")
    ?.addEventListener("change", regenerateInviteWithSettings);
  document
    .getElementById("invite-max-uses")
    ?.addEventListener("change", regenerateInviteWithSettings);

  document.getElementById("copy-code-btn")?.addEventListener("click", () => {
    const codeEl = document.getElementById("invite-code-value");
    if (codeEl) {
      window.copyToClipboard(codeEl.textContent, "Invite code copied!");
    }
  });

  document
    .getElementById("generate-new-invite-btn")
    ?.addEventListener("click", () => {
      if (AppState.currentInviteServerId) {
        window.createServerInvite(AppState.currentInviteServerId);
      } else if (AppState.currentServer) {
        window.createServerInvite(AppState.currentServer.id);
      }
    });

  document.getElementById("settings-btn")?.addEventListener("click", () => {
    window.location.href = "/settings";
  });

  // User avatar click - show status menu
  document.getElementById("user-avatar")?.addEventListener("click", (e) => {
    e.stopPropagation();
    showStatusMenu(e);
  });

  // Search and pinned messages
  document.getElementById("search-btn")?.addEventListener("click", () => {
    if (typeof showSearchModal === "function") window.showSearchModal();
  });

  document.getElementById("pinned-btn")?.addEventListener("click", () => {
    if (typeof showPinnedMessages === "function") window.showPinnedMessages();
  });

  // Server settings button in header
  document
    .getElementById("server-settings-btn")
    ?.addEventListener("click", () => {
      if (AppState.currentServer && typeof openServerSettings === "function") {
        window.openServerSettings(AppState.currentServer);
      }
    });

  // Set as startup conversation button
  document
    .getElementById("set-startup-dm-btn")
    ?.addEventListener("click", (e) => {
      if (!AppState.currentChannel) return;

      const channelId = AppState.currentChannel.id;
      const currentBehavior = localStorage.getItem(
        "plexichat-default-dm-behavior",
      );
      const currentStartupId = localStorage.getItem("plexichat-fixed-dm-id");

      // If already set, unset it (toggle)
      if (
        currentBehavior === "fixed" &&
        String(currentStartupId) === String(channelId)
      ) {
        localStorage.setItem("plexichat-default-dm-behavior", "last");
        e.currentTarget.classList.remove("active");
        e.currentTarget.title = "Set as startup conversation";
        window.showToast('Startup behavior reset to "last conversation"', "info");
      } else {
        // Set as startup
        localStorage.setItem("plexichat-default-dm-behavior", "fixed");
        localStorage.setItem("plexichat-fixed-dm-id", String(channelId));
        e.currentTarget.classList.add("active");
        e.currentTarget.title = "Current startup conversation";
        window.showToast("Current conversation set as startup default", "success");
      }
    });

  // Keyboard shortcuts
  document.addEventListener("keydown", (e) => {
    // Ctrl/Cmd + K for search
    if ((e.ctrlKey || e.metaKey) && e.key === "k") {
      e.preventDefault();
      if (typeof showSearchModal === "function") window.showSearchModal();
    }
    // Ctrl/Cmd + P for pinned messages
    if ((e.ctrlKey || e.metaKey) && e.key === "p") {
      e.preventDefault();
      if (typeof showPinnedMessages === "function") window.showPinnedMessages();
    }
  });

  document.querySelector(".server-item.home")?.addEventListener("click", () => {
    window.selectServer("home");
  });

  document.getElementById("add-dm-btn")?.addEventListener("click", (e) => {
    if (typeof showHomeHeaderMenu === "function") {
      window.showHomeHeaderMenu(e);
    } else {
      window.openModal("add-friend-modal");
    }
  });

  // Channel header menu button (shown when viewing a server)
  document
    .getElementById("channel-header-menu-btn")
    ?.addEventListener("click", (e) => {
      const current = AppState.currentServer;
      const serverObj =
        current && typeof current === "object"
          ? current
          : AppState.servers.find((s) => String(s.id) === String(current));

      if (serverObj) {
        const isOwner =
          String(serverObj.owner_id) === String(AppState.currentUser?.id);
        const canManage =
          isOwner ||
          window.hasPermission(serverObj.id, "server.manage") ||
          window.hasPermission(serverObj.id, "administrator");

        // Primary intent for this button is server settings access.
        // Open settings directly for users who can manage the server.
        if (canManage && typeof openServerSettings === "function") {
          window.openServerSettings(serverObj);
          return;
        }

        // Non-admin members still get the server context menu.
        if (typeof showServerHeaderMenu === "function") {
          window.showServerHeaderMenu(e, serverObj);
        }
      } else {
        // Fallback for stale state: if we have one server selected in UI, try opening its settings directly.
        const activeServerEl = document.querySelector(
          ".server-item.active[data-server-id]",
        );
        const activeServerId = activeServerEl?.getAttribute("data-server-id");
        const activeServer = AppState.servers.find(
          (s) => String(s.id) === String(activeServerId),
        );
        if (activeServer && typeof openServerSettings === "function") {
          window.openServerSettings(activeServer);
        }
      }
    });

  // Welcome screen quick action buttons
  document
    .getElementById("welcome-add-friend")
    ?.addEventListener("click", () => {
      window.openModal("add-friend-modal");
    });

  document
    .getElementById("welcome-join-server")
    ?.addEventListener("click", () => {
      window.openModal("create-server-modal");
    });

  // Emoji trigger in composer
  document
    .getElementById("emoji-trigger-btn")
    ?.addEventListener("click", (e) => {
      const rect = e.target.getBoundingClientRect();
      EmojiPicker.show(
        rect.left,
        rect.top,
        (emoji) => {
          const input = document.getElementById("message-input");
          if (input) {
            input.value += emoji;
            input.focus();
          }
        },
        AppState.currentServer?.id,
      );
    });

  // Sticker trigger in composer
  document
    .getElementById("sticker-trigger-btn")
    ?.addEventListener("click", (e) => {
      const rect = e.target.getBoundingClientRect();
      StickerPicker.show(
        rect.left,
        rect.top,
        async (sticker) => {
          if (!AppState.currentChannel) return;

          // Send message with sticker embed.
          // Signature: window.sendMessage(content, replyToId, attachments, embeds, poll)
          // — the embed array belongs in the embeds slot so the request
          // posts to the current channel as an embed, not an attachment.
          const result = await window.sendMessage("", null, null, null, [
            {
              type: "sticker",
              url: sticker.url,
              title: sticker.name,
            },
          ]);

          if (result && result.id) {
            // Track usage
            PlexiAPI.trackStickerUsage(sticker.id, result.id);
          }
        },
        AppState.currentServer?.id,
      );
    });

  // File attachment button - now queues files instead of auto-sending
  const attachBtn = document.getElementById("attach-btn");
  if (attachBtn) {
    // Get max file size from user features
    let maxFileSizeMB = 10; // Default
    PlexiAPI.getMyFeatures()
      .then((features) => {
        if (
          features &&
          features.tier_limits &&
          features.tier_limits.max_file_size_mb
        ) {
          maxFileSizeMB = features.tier_limits.max_file_size_mb;
          AppState.maxFileSizeMB = maxFileSizeMB;
          // Update tooltip dynamically
          attachBtn.title = `Attach a file (images, videos, documents up to ${maxFileSizeMB}MB)`;
        }
      })
      .catch(() => {});

    let fileInput = document.getElementById("file-input");
    if (!fileInput) {
      fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.id = "file-input";
      fileInput.style.display = "none";
      fileInput.accept = "image/*,video/*,audio/*,.pdf,.doc,.docx,.txt,.zip";
      fileInput.multiple = true;
      document.body.appendChild(fileInput);

      fileInput.addEventListener("change", (e) => {
        const files = Array.from(e.target.files);
        if (!files.length) return;

        if (!AppState.currentChannel) {
          window.showToast("Select a channel first", "error");
          fileInput.value = "";
          return;
        }

        // Initialize pending attachments array
        if (!AppState.pendingAttachments) {
          AppState.pendingAttachments = [];
        }

        // Use dynamic max file size from user tier
        const maxSize = (AppState.maxFileSizeMB || 10) * 1024 * 1024;

        files.forEach((file) => {
          if (file.size > maxSize) {
            window.showToast(
              `${file.name} is too large (max ${AppState.maxFileSizeMB || 10}MB)`,
              "error",
            );
            return;
          }

          // Add to pending attachments
          AppState.pendingAttachments.push(file);
        });

        renderAttachmentPreviews();
        fileInput.value = "";
        document.getElementById("message-input")?.focus();
      });
    }

    attachBtn.addEventListener("click", () => {
      fileInput.click();
    });
  }

  // Initialize pending attachments
  AppState.pendingAttachments = [];

  window.addEventListener("beforeunload", () => {
    WebSocketManager.disconnect();
  });

  // Handle browser back/forward navigation
  window.addEventListener("popstate", (e) => {
    if (e.state?.server) {
      window.selectServer(e.state.server);
      if (e.state.channel) {
        window.selectChannel(e.state.channel);
      }
    }
  });

  // Mark current channel as read when window is focused
  window.addEventListener("focus", () => {
    if (AppState.currentChannel && AppState.currentChannel.id) {
      const channelTypeForAck = AppState.currentChannel.channel_type;
      if (channelTypeForAck !== "voice" && channelTypeForAck !== "stage") {
        PlexiAPI.acknowledgeMessages(AppState.currentChannel.id).catch(
          () => {},
        );
      }
      // Also fetch last read for current channel
      PlexiAPI.getLastRead(AppState.currentChannel.id).then(lr => {
        if (!lr.error) {
          AppState.lastRead[String(AppState.currentChannel.id)] = { messageId: lr.last_read_message_id, timestamp: lr.last_read_at };
        }
      }).catch(() => {});
    }
  });
}

// Mobile handling functions moved to mobile.js
// This ensures no conflicts with MobileManager

window.updateUserPanel = updateUserPanel;
window.showServerStatusNotice = showServerStatusNotice;
window.hideServerStatusNotice = hideServerStatusNotice;

// Attachment preview functions
function renderAttachmentPreviews() {
  let container = document.getElementById("attachment-preview-container");
  // Revoke URLs from the previous render before replacing its HTML. This
  // prevents repeated renders/removals from retaining File blobs.
  for (const url of AppState._attachmentPreviewUrls || []) URL.revokeObjectURL(url);
  AppState._attachmentPreviewUrls?.clear();
  const inputContainer = document.getElementById("message-input-container");

  if (!inputContainer) return;

  if (!container) {
    container = document.createElement("div");
    container.id = "attachment-preview-container";
    container.className = "attachment-preview-container";
    container.addEventListener("click", (event) => {
      const button = event.target.closest(".remove-attachment");
      if (!button) return;
      removeAttachment(button.dataset.removeIndex);
    });
    inputContainer.insertBefore(container, inputContainer.firstChild);
  }

  if (
    !AppState.pendingAttachments ||
    AppState.pendingAttachments.length === 0
  ) {
    for (const url of AppState._attachmentPreviewUrls || []) URL.revokeObjectURL(url);
    AppState._attachmentPreviewUrls?.clear();
    container.remove();
    return;
  }

  container.innerHTML = AppState.pendingAttachments
    .map((file, index) => {
      const isImage = file.type.startsWith("image/");
      const fileSize = formatFileSize(file.size);

      if (isImage) {
        const url = URL.createObjectURL(file);
        if (!AppState._attachmentPreviewUrls) AppState._attachmentPreviewUrls = new Set();
        AppState._attachmentPreviewUrls.add(url);
        return `
                <div class="attachment-preview-item" data-index="${index}">
                    <div class="preview-image-wrapper">
                        <img src="${window.sanitizeUrl(url)}" alt="${window.escapeAttribute(file.name)}">
                    </div>
                    <div class="file-info">
                        <span class="file-name" title="${window.escapeAttribute(file.name)}">${window.escapeHtml(file.name)}</span>
                        <span class="file-size">${fileSize}</span>
                    </div>
                    <button class="remove-attachment" type="button" data-remove-index="${index}" title="Remove attachment">&times;</button>
                </div>
            `;
      } else {
        return `
                <div class="attachment-preview-item" data-index="${index}">
                    <div class="file-icon">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                    </div>
                    <div class="file-info">
                        <span class="file-name" title="${window.escapeAttribute(file.name)}">${window.escapeHtml(file.name)}</span>
                        <span class="file-size">${fileSize}</span>
                    </div>
                    <button class="remove-attachment" type="button" data-remove-index="${index}" title="Remove attachment">&times;</button>
                </div>
            `;
      }
    })
    .join("");
}

function removeAttachment(index) {
  const attachmentIndex = Number.parseInt(index, 10);
  if (AppState.pendingAttachments && Number.isInteger(attachmentIndex)) {
    AppState.pendingAttachments.splice(attachmentIndex, 1);
    renderAttachmentPreviews();
  }
}

function clearAttachmentPreviews() {
  AppState.pendingAttachments = [];
  for (const url of AppState._attachmentPreviewUrls || []) URL.revokeObjectURL(url);
  AppState._attachmentPreviewUrls?.clear();
  const container = document.getElementById("attachment-preview-container");
  if (container) container.remove();
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

window.removeAttachment = removeAttachment;
window.clearAttachmentPreviews = clearAttachmentPreviews;
window.autoOpenLastChat = autoOpenLastChat;
