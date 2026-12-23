// Attachment preview rendering and the pending-attachment list.

import {
} from '../suite/shared/navigation.js';
import { autoOpenLastChat } from './lifecycle.js';
import { createAttachmentPreviewUrlCache } from './attachment-preview-urls.js';
// Filenames are interpolated into innerHTML below. Use the canonical static
// escapers from ui/sanitize.js, never the mutable `window.escapeHtml` /
// `window.escapeAttribute` / `window.sanitizeUrl` bridges installed by the UI
// barrel: a DOM-clobbered name, a third-party script, or a load order where the
// barrel has not run can replace those bridges with identity functions and turn
// a crafted filename into stored XSS.
import { escapeHtml, escapeAttribute, sanitizeUrl } from '../ui/sanitize.js';

// A paste or file pick could queue an unlimited number of near-limit files,
// pinning the tab while preview object URLs were built. Bound the queue length
// and its total byte size at a single choke point shared by both entry points.
export const MAX_PENDING_ATTACHMENTS = 20;
export const MAX_PENDING_TOTAL_BYTES = 100 * 1024 * 1024;

export function queueAttachmentError(file) {
  const queue = AppState.pendingAttachments || [];
  if (queue.length >= MAX_PENDING_ATTACHMENTS) {
    return `Too many attachments queued (max ${MAX_PENDING_ATTACHMENTS})`;
  }
  const maxSize = (AppState.maxFileSizeMB || 10) * 1024 * 1024;
  if (file.size > maxSize) {
    return `${file.name} is too large (max ${AppState.maxFileSizeMB || 10}MB)`;
  }
  let total = file.size || 0;
  for (const queued of queue) total += queued.size || 0;
  if (total > MAX_PENDING_TOTAL_BYTES) {
    return "Attachments exceed the 100MB batch limit";
  }
  return null;
}

// Lazily initialized because AppState is installed by the UI barrel. The cache
// owns the full object-URL lifecycle: one URL per File, revoked only when that
// File leaves the queue. Bounded to the same cap as the queue itself.
function previewUrlCache() {
  if (!AppState._attachmentPreviewUrls) {
    AppState._attachmentPreviewUrls = createAttachmentPreviewUrlCache(MAX_PENDING_ATTACHMENTS);
  }
  return AppState._attachmentPreviewUrls;
}

export function renderAttachmentPreviews() {
  const inputContainer = document.getElementById("message-input-container");
  if (!inputContainer) return;

  let container = document.getElementById("attachment-preview-container");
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

  const pending = AppState.pendingAttachments || [];
  if (pending.length === 0) {
    clearAttachmentPreviews();
    return;
  }

  const cache = previewUrlCache();
  container.innerHTML = pending
    .map((file, index) => {
      const isImage = file.type.startsWith("image/");
      const fileSize = formatFileSize(file.size);

      if (isImage) {
        // Reuse the URL minted for this File on the previous render. Only a
        // newly queued File mints a URL; removals no longer churn every image.
        const url = cache.get(file);
        return `
                <div class="attachment-preview-item" data-index="${index}">
                    <div class="preview-image-wrapper">
                        <img src="${escapeAttribute(sanitizeUrl(url))}" alt="${escapeAttribute(file.name)}">
                    </div>
                    <div class="file-info">
                        <span class="file-name" title="${escapeAttribute(file.name)}">${escapeHtml(file.name)}</span>
                        <span class="file-size">${fileSize}</span>
                    </div>
                    <button class="remove-attachment" type="button" data-remove-index="${index}" title="Remove attachment" aria-label="${escapeAttribute(removeAttachmentLabel(file.name, file.size))}">&times;</button>
                </div>
            `;
      } else {
        return `
                <div class="attachment-preview-item" data-index="${index}">
                    <div class="file-icon">
                        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                    </div>
                    <div class="file-info">
                        <span class="file-name" title="${escapeAttribute(file.name)}">${escapeHtml(file.name)}</span>
                        <span class="file-size">${fileSize}</span>
                    </div>
                    <button class="remove-attachment" type="button" data-remove-index="${index}" title="Remove attachment" aria-label="${escapeAttribute(removeAttachmentLabel(file.name, file.size))}">&times;</button>
                </div>
            `;
      }
    })
    .join("");

  // Release URLs for files that left the queue since the previous render.
  cache.prune(pending);
}

export function removeAttachment(index) {
  const attachmentIndex = Number.parseInt(index, 10);
  if (AppState.pendingAttachments && Number.isInteger(attachmentIndex)) {
    AppState.pendingAttachments.splice(attachmentIndex, 1);
    renderAttachmentPreviews();
  }
}

export function clearAttachmentPreviews() {
  AppState.pendingAttachments = [];
  // Revoke every live preview URL before dropping the cache so no File blob is
  // retained and no URL can be reused for a different file or account.
  AppState._attachmentPreviewUrls?.clear();
  const container = document.getElementById("attachment-preview-container");
  if (container) container.remove();
}

// Files queued in the shared composer belong to the channel they were picked
// in, exactly like the draft text. Parked queues keyed by channel id; dropped
// on a same-tab account switch (channel ids are not namespaced by account).
const _queuedByChannel = new Map();
// Channel the live queue actually belongs to. Tracked here rather than read
// from AppState.currentChannel: a switch to an uncached channel swaps the
// composer before its fetch commits, so during rapid A -> A re-selection the
// caller's "outgoing" id can still name the channel before A and park A's
// files under it. The queue's owner is whatever the last swap installed.
let _composerChannelId = null;

function channelScopeKey(channelId) {
  return channelId == null || channelId === "" ? null : String(channelId);
}

/**
 * Carry the attachment queue across a channel switch, mirroring the draft
 * swap: the outgoing channel's queued files are parked and the incoming
 * channel's are restored (empty when it has none). Without this the one
 * shared AppState.pendingAttachments queue leaked into every channel, and
 * the next send uploaded files picked in a different conversation.
 * @param {string|number|null} outgoingChannelId
 * @param {string|number|null} incomingChannelId
 */
export function swapAttachments(outgoingChannelId, incomingChannelId) {
  const incoming = channelScopeKey(incomingChannelId);
  const outgoing = _composerChannelId ?? channelScopeKey(outgoingChannelId);
  if (outgoing && outgoing !== incoming) {
    const queue = AppState.pendingAttachments || [];
    // Overwrite on every departure so a queue emptied or edited while the
    // channel was open is never resurrected from a stale parked copy.
    if (queue.length > 0) _queuedByChannel.set(outgoing, queue.slice());
    else _queuedByChannel.delete(outgoing);
  }
  if (incoming && incoming !== outgoing) {
    AppState.pendingAttachments = (_queuedByChannel.get(incoming) || []).slice();
  }
  if (incoming) _composerChannelId = incoming;
  renderAttachmentPreviews();
}

/** Drop every parked queue (same-tab account switch / sign-out). */
export function clearAttachmentScopes() {
  _queuedByChannel.clear();
  _composerChannelId = null;
}

export function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

/**
 * Accessible name for a pending chip's remove button. `title="Remove
 * attachment"` read identically on every chip, so a screen-reader user could
 * not tell which queued file a button would drop. Derived only from this
 * call's arguments, so no account-scoped state can leak between renders.
 */
export function removeAttachmentLabel(filename, size) {
    const name = String(filename || "").trim() || "attachment";
    const weight = size === null || size === undefined ? "" : ` (${formatFileSize(size)})`;
    return `Remove ${name}${weight}`;
}

window.removeAttachment = removeAttachment;
window.clearAttachmentPreviews = clearAttachmentPreviews;
window.clearAttachmentScopes = clearAttachmentScopes;
window.autoOpenLastChat = autoOpenLastChat;
