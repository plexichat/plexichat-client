// Application boot: session check, capability load, cached hydration and the
// first route.

import {
    parseSuiteHash,
} from '../suite/shared/navigation.js';
import { flagFieldError, clearFieldError } from './form-field-errors.js';
import { showProvisionalLicenseBanner } from './bootstrap.js';
import { setupEventListeners } from '../app.js';
import { reconcileUserScopedCache } from './lifecycle.js';
import { showBootstrapError } from './connection.js';
import { getInitialSuiteHash } from './bootstrap.js';
import { checkHttpConnection } from './connection.js';
import { handleInitialRoute } from './lifecycle.js';
import { startStatusPolling } from './lifecycle.js';
import { loadCurrentUser } from './user-panel.js';
import { updateUserPanel } from './user-panel.js';
import { readStorage } from '../storage.js';
import { resolveBootServerUrl } from './boot-config.js';


export async function init() {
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
  // Read through the bounded, throw-safe storage helper. The stored server
  // URL becomes PlexiAPI's base URL, so an oversized or stale value must not
  // flow into every subsequent request. readStorage rejects oversized values
  // and degrades cleanly when storage is blocked; the same-origin fallback
  // below remains usable in that case.
  const savedServerUrl = readStorage("plexichat_server_url", "") || "";
  // Every candidate is validated before it can become the API base. Using the
  // raw cfg.serverUrl here used to bypass the checks config-bootstrap.js had
  // already applied, allowing credentials / non-web schemes to be injected
  // through a tampered config and shipped as the base of credentialed fetches.
  const savedApiUrl = resolveBootServerUrl({
    configServerUrl: cfg.serverUrl,
    storedServerUrl: savedServerUrl,
    defaultServerUrl: window.PLEXICHAT_DEFAULT_SERVER,
    fallbackOrigin: window.location.origin,
  });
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

  // The channel shimmer is purely visual: mark the shared list busy so
  // assistive tech knows the initial channel load is in flight. The flag is
  // released by renderChannelList() once real channel rows replace the shimmer.
  if (channelList) {
    channelList.setAttribute('aria-busy', 'true');
    channelList.innerHTML = window.renderSkeletonChannels(5);
  }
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
  const POLL_ERROR_ID = pollError?.id || "create-poll-error";

  // Poll option inputs are created at runtime, so a placeholder alone is not
  // an accessible name (WCAG 4.1.2). Build every option input through one
  // helper so both the starter rows and newly added rows get the same
  // programmatic name, kept in sync with the visible "Option N" hint.
  const createPollOptionInput = (currentCount) => {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "form-input poll-option-input";
    input.maxLength = 120;
    input.placeholder = `Option ${currentCount + 1}`;
    input.setAttribute("aria-label", `Poll option ${currentCount + 1}`);
    return input;
  };

  // The inline error was announced (role=alert) but never tied to the control
  // that failed: no aria-invalid, no aria-describedby and focus stayed on the
  // submit button. Route each failure through the shared field-error helper so
  // the offending control is flagged, described and focused, and clears on
  // correction. Toast/form copy and the live-region semantics are unchanged.
  const clearPollFieldErrors = () => {
    clearFieldError("poll-question", POLL_ERROR_ID);
    clearFieldError("poll-duration", POLL_ERROR_ID);
    pollOptionsList?.querySelectorAll(".poll-option-input").forEach((input, index) => {
      if (!input.id) input.id = `poll-option-${index}`;
      clearFieldError(input.id, POLL_ERROR_ID);
    });
    if (pollAddOptionBtn?.id) clearFieldError(pollAddOptionBtn.id, POLL_ERROR_ID);
  };

  const flagPollOptionsError = (message) => {
    const first = pollOptionsList?.querySelector(".poll-option-input") || pollAddOptionBtn;
    if (!first) return;
    if (!first.id) first.id = "poll-option-0";
    flagFieldError(first.id, POLL_ERROR_ID, message);
  };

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
    const input = createPollOptionInput(currentCount);
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "icon-btn poll-option-remove";
    removeBtn.setAttribute("aria-label", "Remove poll option");
    removeBtn.innerHTML = "&times;";
    removeBtn.addEventListener("click", () => {
      row.remove();
      const rows = pollOptionsList.querySelectorAll(".poll-option-row");
      rows.forEach((r, idx) => {
        const inputEl = r.querySelector("input");
        if (inputEl && !inputEl.value) {
          inputEl.placeholder = `Option ${idx + 1}`;
          inputEl.setAttribute("aria-label", `Poll option ${idx + 1}`);
        }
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

    clearPollFieldErrors();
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
      flagFieldError("poll-question", POLL_ERROR_ID, "Question is required");
      return;
    }
    if (options.length < 2) {
      if (pollError) pollError.textContent = "Add at least 2 options";
      flagPollOptionsError("Add at least 2 options");
      return;
    }

    let durationHours = null;
    if (durationValue) {
      const parsed = Number(durationValue);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 168) {
        if (pollError)
          pollError.textContent = "Duration must be between 1 and 168 hours";
        flagFieldError("poll-duration", POLL_ERROR_ID, "Duration must be between 1 and 168 hours");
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
  const channelShortcutsPromise =
    typeof window.loadChannelBookmarks === "function"
      ? window.loadChannelBookmarks()
      : Promise.resolve();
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
    channelShortcutsPromise,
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
