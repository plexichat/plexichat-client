// Event listener wiring for the composer and the shell.

import {
} from '../suite/shared/navigation.js';
import { showStatusMenu } from './user-panel.js';
import { readStorage, writeStorage } from '../storage.js';
import { renderAttachmentPreviews, queueAttachmentError } from './attachments.js';
// Static, non-clobberable URL sanitizer. `window.sanitizeUrl` is a plain
// writable bridge installed for legacy scripts; another page script, a DOM
// clobbering gadget or a load-order race can replace it with an identity
// function and turn a server-provided sticker URL into a stored XSS vector.
import { sanitizeUrl } from '../ui/sanitize.js';
import { handleHistoryPop } from '../ui/history-dismiss.js';
import { createHistoryReplay } from './view-history.js';
import { isEditableTarget } from './shortcut-guard.js';
import { setStartupPressed } from './startup-dm-aria.js';
import { inviteRegenerationTarget } from './invite-scope.js';

// popstate replays history entries whose state may have been pushed by an
// older build, a deep link, or any same-origin script. Treat those values as
// untrusted: bound and type-check them before they reach selectServer /
// selectChannel, which drive network calls and CSS selectors. This mirrors
// the deep-link bounds in lifecycle.js.
const MAX_HISTORY_STATE_VALUE_LENGTH = 256;
function boundedHistoryValue(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  return String(value).length <= MAX_HISTORY_STATE_VALUE_LENGTH ? value : null;
}

export function setupShellListeners() {
  // Regenerate the invite when expiry/max-uses change so the settings shown
  // in this modal actually apply. Previously they were only read at creation
  // time, so a first-time user always got defaults and their selection took
  // effect on the NEXT invite.
  const regenerateInviteWithSettings = () => {
    const target = inviteRegenerationTarget(AppState);
    if (!target) return;
    if (target.type === 'server') {
      window.createServerInvite(target.id);
    } else {
      window.createChannelInvite(target.id);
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

  // User avatar opens the status menu. It is a bare <div> in app.html, so it
  // had button-like behaviour for pointer users only. Give it button semantics
  // and a keyboard path that anchors the menu to the focused avatar instead of
  // the viewport corner; the shared ContextMenu restores focus to its opener
  // on dismissal, so the new tab stop is never stranded.
  const userAvatar = document.getElementById("user-avatar");
  if (userAvatar) {
    userAvatar.setAttribute("role", "button");
    userAvatar.setAttribute("tabindex", "0");
    userAvatar.setAttribute("aria-label", "Change your status");
    userAvatar.setAttribute("aria-haspopup", "menu");

    const openStatusMenu = (e) => {
      e.stopPropagation();
      showStatusMenu(e);
    };
    userAvatar.addEventListener("click", openStatusMenu);
    userAvatar.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " " &&
          e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
      e.preventDefault();
      e.stopPropagation();
      // Keyboard activation has no pointer coordinates. Anchor the menu to the
      // focused avatar, matching the channel/member context-menu behaviour.
      const rect = typeof userAvatar.getBoundingClientRect === "function"
        ? userAvatar.getBoundingClientRect()
        : null;
      const x = rect ? rect.left : e.clientX;
      const y = rect ? rect.top + Math.min(rect.height || 0, 20) : e.clientY;
      openStatusMenu({ clientX: x, clientY: y, stopPropagation() {} });
    });
  }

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
      const currentBehavior = readStorage("plexichat-default-dm-behavior");
      const currentStartupId = readStorage("plexichat-fixed-dm-id");

      // If already set, unset it (toggle)
      if (
        currentBehavior === "fixed" &&
        String(currentStartupId) === String(channelId)
      ) {
        writeStorage("plexichat-default-dm-behavior", "last");
        e.currentTarget.classList.remove("active");
        setStartupPressed(e.currentTarget, false);
        e.currentTarget.title = "Set as startup conversation";
        window.showToast('Startup behavior reset to "last conversation"', "info");
      } else {
        // Set as startup
        writeStorage("plexichat-default-dm-behavior", "fixed");
        writeStorage("plexichat-fixed-dm-id", String(channelId));
        e.currentTarget.classList.add("active");
        setStartupPressed(e.currentTarget, true);
        e.currentTarget.title = "Current startup conversation";
        window.showToast("Current conversation set as startup default", "success");
      }
    });

  // Keyboard shortcuts. A global chord must not fire while the user is typing
  // in the composer, a search field or a contenteditable editor: opening a
  // modal there moved focus and dropped in-progress text, and these chords
  // also overrode the browser's own Ctrl/Cmd+K / Ctrl/Cmd+P defaults.
  document.addEventListener("keydown", (e) => {
    if (isEditableTarget(e.target)) return;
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
            // Insert at the live caret, replacing any selection: appending
            // with `input.value += emoji` moved a mid-message caret to the
            // end and ignored selected text. setRangeText() keeps the native
            // selection semantics and leaves the caret after the emoji.
            const start = Number.isFinite(input.selectionStart)
              ? input.selectionStart
              : input.value.length;
            const end = Number.isFinite(input.selectionEnd)
              ? input.selectionEnd
              : start;
            if (typeof input.setRangeText === "function") {
              input.setRangeText(emoji, start, end, "end");
            } else {
              input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
            }
            input.focus();
            // Programmatic edits fire no `input` event, so the autosize,
            // character counter and draft listeners would keep describing the
            // pre-insert text until the next keystroke.
            const view = input.ownerDocument?.defaultView;
            const EventCtor = view?.Event || (typeof Event !== "undefined" ? Event : null);
            if (EventCtor) input.dispatchEvent(new EventCtor("input", { bubbles: true }));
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

          // Sticker metadata is server-provided. Refuse non-web URLs so a
          // data:/javascript: value cannot become a live link or embedded
          // resource downstream. Relative media paths still resolve to http(s).
          // Use the statically imported sanitizer, never the mutable
          // `window.sanitizeUrl` bridge: a clobbered bridge would let an
          // active URL through into a persisted embed and then into markup.
          const safeStickerUrl = sanitizeUrl(sticker && sticker.url, ['http:', 'https:']);
          if (!safeStickerUrl) {
            window.showToast('This sticker has an invalid image URL', 'error');
            return;
          }
          const stickerTitle = typeof sticker.name === 'string' && sticker.name.length <= 120
            ? sticker.name : 'Sticker';

          // Send message with sticker embed.
          // Signature: window.sendMessage(content, replyToId, attachments, embeds, poll)
          // — the embed array belongs in the embeds slot so the request
          // posts to the current channel as an embed, not an attachment.
          const result = await window.sendMessage("", null, null, null, [
            {
              type: "sticker",
              url: safeStickerUrl,
              title: stickerTitle,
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

        files.forEach((file) => {
          const queueError = queueAttachmentError(file);
          if (queueError) {
            window.showToast(queueError, "error");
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

  // Back/Forward restores an existing entry, so replay it without writing
  // new history entries (a push per replay is what trapped Back in a loop).
  // Replays are serialized: a burst of Back presses must not race the shared
  // channel view, and only the newest queued entry is worth replaying.
  const replayHistoryEntry = createHistoryReplay({
    selectServer: (serverId, autoSelectDefault) =>
      window.selectServer(serverId, autoSelectDefault),
    selectChannel: (channelId) => window.selectChannel(channelId),
  });

  // Handle browser back/forward navigation. History state is untrusted
  // input, so only bounded, primitive server/channel values are restored.
  window.addEventListener("popstate", (e) => {
    // An open mobile drawer/sheet (or the marker entry it pushed) owns this
    // Back press: it was already dismissed, do not also navigate the channel
    // behind it. The marker state copies the current entry, so replaying it
    // here would look like a legitimate server/channel navigation.
    if (handleHistoryPop(e)) return;
    const server = boundedHistoryValue(e.state?.server);
    if (!server) return;
    replayHistoryEntry({
      server,
      channel: boundedHistoryValue(e.state?.channel),
    });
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
