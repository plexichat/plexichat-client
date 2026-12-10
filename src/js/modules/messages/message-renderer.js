/**
 * Message Renderer Module
 * Direct DOM placement, message items, time-grouping, attachments, embeds, and polls.
 * Extracted from message-ui.js
 */

import { escapeAttribute, escapeHtml, sanitizeUrl, sanitizeCssColor, sanitizeMessageHtml, sanitizePresenceClass, setSafeInnerHtml } from './message-sanitize.js';
import { isCompactGroupLast, shouldCompactMessage, stampCompactGroupLast } from './message-grouping.js';
import { formatAbsoluteTimestamp } from '../../ui/format.js';
import { readStorage } from '../../storage.js';
import { getReaderNames } from './reader-signature.js';
import { mediaTranscriptButtonMarkup } from '../../ui/media-transcript.js';

const REACTION_GROUP_LABEL = "Reactions";

/**
 * Phosphor glyph for each system event type emitted by the messaging service.
 * System rows are text-only, so the icon is what distinguishes a join from a
 * rename at a glance. Unknown event types fall back to a neutral info glyph.
 */
const SYSTEM_EVENT_ICONS = {
    group_created: "ph-users-three",
    group_renamed: "ph-pencil-simple",
    user_added: "ph-user-plus",
    user_removed: "ph-user-minus",
    user_left: "ph-sign-out",
};

const DEFAULT_SYSTEM_ICON = "ph-info";

/**
 * Attachment extension tables used by renderAttachment().
 *
 * Every message render maps over its attachments and calls renderAttachment()
 * once per file (virtual-list scroll, reconnect, thread open). The five
 * constant arrays used to be rebuilt on every call. Build them once, lazily,
 * and share the read-only tables across calls: only .includes() reads them,
 * so sharing cannot leak per-account state. A build counter is exposed so one
 * build across many renders can be asserted deterministically.
 */
let _attachmentExtSets = null;
export const attachmentExtSetsStats = { builds: 0 };
export function getAttachmentExtSets() {
    if (_attachmentExtSets === null) {
        _attachmentExtSets = {
            image: ["jpg", "jpeg", "png", "gif", "webp", "svg"],
            video: ["mp4", "webm", "mov", "avi"],
            audio: ["mp3", "wav", "ogg", "flac", "m4a"],
            text: ["txt", "md", "json", "xml", "csv", "log", "ini", "cfg", "yaml", "yml", "html", "css", "js", "ts", "py", "java", "c", "cpp", "h", "hpp", "sh", "bat", "ps1", "sql", "rb", "go", "rs", "php"],
            pdf: ["pdf"],
        };
        attachmentExtSetsStats.builds += 1;
    }
    return _attachmentExtSets;
}
export function clearAttachmentExtSets() {
    _attachmentExtSets = null;
    attachmentExtSetsStats.builds = 0;
}

/**
 * Build an id -> message lookup for reply references, once per render pass.
 *
 * Every row with `reply_to_id` used to run its own linear `.find()` over the
 * whole channel array. For a busy channel where many messages are replies that
 * made a full repaint O(replies x messages); with N replies the index makes it
 * O(messages + replies) instead.
 *
 * The index carries the channel it was built for and is created afresh from the
 * current `AppState` on every render, so an edited/removed message can never
 * serve a stale reply preview and a different channel's map is never reused.
 * First occurrence wins, matching the old `.find()` on duplicate ids.
 * @param {string|number} channelId
 * @param {Array} messages
 * @returns {{channelId: string, byId: Map<string, object>}}
 */
function buildReplyIndex(channelId, messages) {
    const byId = new Map();
    for (const m of messages) {
        if (!m || m.id == null) continue;
        const key = String(m.id);
        if (!byId.has(key)) byId.set(key, m);
    }
    return { channelId: String(channelId), byId };
}

/**
 * Accessible name for a reaction chip: the visible chip is an emoji glyph plus
 * a bare number, which reads as "thumbs up three" without context.
 * @param {string} emoji
 * @param {number} count
 * @param {boolean} mine whether the current user already reacted
 */
function reactionChipLabel(emoji, count, mine) {
    const noun = count === 1 ? "reaction" : "reactions";
    const owned = mine ? ", including yours" : "";
    return `${emoji}: ${count} ${noun}${owned}`;
}

/**
/**
 * Accessible name for the avatar presence dot. In a message row the state is
 * painted only as a coloured/shaped glyph on an otherwise empty <span>, so
 * assistive tech announces nothing. Give that non-text cue a text alternative
 * derived only from the allowlisted presence class (no shared state).
 * @param {string} status allowlisted presence status
 */
function presenceDotLabel(status) {
    switch (status) {
        case "online": return "Online";
        case "idle": return "Away";
        case "dnd": return "Busy";
        case "invisible": return "Invisible";
        default: return "Offline";
    }
}

/**
 * Short "size · TYPE" hint rendered beside a downloaded file so its weight and
 * kind are visible *before* the user clicks. Mirrors the composer preview's
 * `.file-size`; derived only from this call's arguments (no shared state), so
 * it stays correct across account switches. Returns '' when there is nothing
 * useful to show (older messages without a `size` field).
 */
function formatAttachmentMeta(filename, size) {
    let sizeLabel = "";
    if (size !== null && size !== undefined && size !== "") {
        const bytes = Number(size);
        if (Number.isFinite(bytes) && bytes >= 0) {
            if (bytes < 1024) sizeLabel = `${bytes} B`;
            else if (bytes < 1024 * 1024) sizeLabel = `${(bytes / 1024).toFixed(1)} KB`;
            else sizeLabel = `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
        }
    }
    const ext = String(filename || "").split(".").pop().toLowerCase();
    const typeLabel = ext && ext.length <= 8 ? ext.toUpperCase() : "";
    return [sizeLabel, typeLabel].filter(Boolean).join(" · ");
}

/**
 * Accessible name for an icon-only attachment download link. Video, audio,
 * text and PDF previews expose just a download glyph, so without a name a
 * screen reader announces only "link" with no way to tell what it downloads.
 * Pure and derived only from this call's filename (no shared state), so it
 * stays correct across account switches.
 * @param {string} filename
 */
function attachmentDownloadLabel(filename) {
    const name = String(filename || "").trim();
    return name ? `Download ${name}` : "Download attachment";
}

/**
 * Accessible name for the clickable PDF preview tile. The tile is a bare
 * <div> with only a click handler, so keyboard and screen-reader users had no
 * way to open the preview a pointer click opens. Pure and derived from this
 * call's filename (no shared state), so it stays correct across account
 * switches.
 * @param {string} filename
 */
function attachmentPdfPreviewLabel(filename) {
    const name = String(filename || "").trim();
    return name ? `Preview PDF: ${name}` : "Preview PDF attachment";
}

/**
 * Accessible name for the image preview link. The <img> alt keeps the filename
 * as the image's own text alternative; the link itself used to have no name at
 * all, so assistive tech announced only "link" with no hint that activation
 * opens a preview in a new tab. Pure and derived from this call's filename.
 */
function attachmentPreviewLabel(filename) {
    const name = String(filename || "").trim();
    return name ? `Preview ${name} in a new tab` : "Preview attachment in a new tab";
}

/**
 * Accessible name for a media element in a message attachment. Native controls
 * are keyboard operable but expose no name of their own; without this a screen
 * reader announces only "video"/"audio", with no clue which file it belongs to.
 * Pure and derived only from this call's filename/kind (no shared state), so it
 * stays correct across account switches.
 * @param {string} filename
 * @param {'video'|'audio'} kind
 */
function attachmentMediaLabel(filename, kind = "media") {
    const name = String(filename || "").trim();
    const noun = kind === "video" ? "Video" : kind === "audio" ? "Audio" : "Media";
    return name ? `${noun}: ${name}` : `${noun} attachment`;
}

/**
 * Hover action bar for a message row. The buttons carry an explicit
 * aria-label because an icon glyph is not an accessible name, and
 * type="button" so a stray form association can never turn them into
 * submit buttons.
 * @param {{ own?: boolean }} [options]
 */
function messageActionsHtml({ own = false } = {}) {
    return `
                <div class="message-actions">
                    <button type="button" class="icon-btn emoji-btn" title="Add Reaction" aria-label="Add reaction"><i class="ph ph-smiley" aria-hidden="true"></i></button>
                    <button type="button" class="icon-btn reply-btn" title="Reply" aria-label="Reply"><i class="ph ph-arrow-bend-left-up" aria-hidden="true"></i></button>
                    ${own ? '<button type="button" class="icon-btn edit-btn" title="Edit" aria-label="Edit message"><i class="ph ph-pencil-simple" aria-hidden="true"></i></button>' : ""}
                    ${own ? '<button type="button" class="icon-btn delete-btn" title="Delete" aria-label="Delete message"><i class="ph ph-trash" aria-hidden="true"></i></button>' : ""}
                </div>`;
}

/**
 * Short plain-text name for a focusable message row. The row markup is rich
 * (avatars, ticks, embeds), so the body is read back from the rendered text
 * once it is in the DOM rather than rebuilt from the raw markdown.
 * @param {HTMLElement} el
 * @param {Object} message
 */
function messageRowLabel(el, message) {
    const body = el.querySelector(".message-text")?.textContent
        || el.querySelector(".message-system-text")?.textContent
        || el.querySelector(".message-tombstone-text")?.textContent
        || "";
    const summary = body.replace(/\s+/g, " ").trim();
    const clipped = summary.length > 200 ? `${summary.slice(0, 200)}…` : summary;
    const isSystem = message?.metadata?.system === true
        || String(message?.message_type || "").toLowerCase() === "system"
        || String(message?.author_id) === "0";
    if (isSystem && clipped) {
        return `System message: ${clipped}`;
    }
    const author = message.author_username || "Unknown User";
    // The accessible name carries the exact date, not the short HH:MM label
    // (which cannot distinguish messages from different days) and not the
    // relative label (which goes stale while the row stays mounted).
    const time = formatAbsoluteTimestamp(message.created_at);
    const head = time ? `${author}, ${time}` : author;
    return clipped ? `${head}: ${clipped}` : head;
}

/**
 * `title` attribute with a message's absolute date and time.
 *
 * The visible label is relative ("Just now", "5m ago") on full rows and
 * time-of-day only (HH:MM) on grouped rows, so hovering or focusing a
 * timestamp is the only way to recover the exact instant. Empty when the
 * timestamp cannot be parsed, so the attribute is omitted rather than set to
 * an empty tooltip.
 * @param {number|string} createdAt
 * @returns {string}
 */
function timestampTitleAttr(createdAt) {
    const absolute = formatAbsoluteTimestamp(createdAt);
    return absolute ? ` title="${escapeAttribute(absolute)}"` : '';
}

/**
 * Placeholder for a channel with no messages. Kept on the historical
 * `.no-messages` class because the live-message append path removes that
 * node by name; the icon and hint make the state read as deliberate rather
 * than as a failed render.
 */
function emptyMessagesHtml() {
    return `
        <div class="no-messages" role="note">
            <span class="no-messages-icon" aria-hidden="true"><i class="ph ph-chat-circle-dots"></i></span>
            <p class="no-messages-title">No messages yet</p>
            <p class="no-messages-hint">Start the conversation by sending the first message.</p>
        </div>`;
}

const MessageRenderer = {
    /**
     * Render compact messages with time-grouping into the messages list.
     */
    renderMessages(channelId, handlers) {
        const now = Date.now();
        // Only throttle repeated re-renders of the SAME channel. A channel switch
        // must always paint immediately (otherwise the instant cache render for the
        // newly-selected channel gets silently dropped and it looks like it hangs).
        const sameChannel = String(channelId) === String(this._lastRenderedChannelId);
        if (sameChannel && now - (this._lastRenderTime || 0) < (this.RENDER_THROTTLE_MS || 500)) return;
        this._lastRenderTime = now;
        this._lastRenderedChannelId = String(channelId);

        // A repaint means any in-flight loadSecureMedia poll belongs to markup
        // that no longer exists. Left alone, switching channels let every poll
        // run to exhaustion (10 x 100ms each) against dead element ids.
        if (window.MessageParser && typeof window.MessageParser._cancelMediaRetryTimers === 'function') {
            window.MessageParser._cancelMediaRetryTimers();
        }

        const list = document.getElementById("messages-list");
        if (!list) return;

        const messages = AppState.messages[channelId] || [];
        if (messages.length === 0) {
            if (window.MessageVirtualList) window.MessageVirtualList.clear(list);
            setSafeInnerHtml(list, this.emptyStateHTML());
            return;
        }
        // One index per render pass, not one linear scan per reply reference.
        const replyIndex = buildReplyIndex(channelId, messages);

        // Large channels use windowed rendering: only the visible slice (plus
        // a buffer) becomes DOM nodes, with spacers preserving scroll height.
        // Small channels keep the simple path below, which existing callers
        // and tests rely on.
        const virtualOptions = handlers && handlers.virtual;
        if (window.MessageVirtualList && typeof window.MessageVirtualList.shouldVirtualize === 'function'
            && window.MessageVirtualList.shouldVirtualize(messages, virtualOptions || {})) {
            const container = list.closest(".messages-container") || list.parentElement;
            const lastRead = AppState.lastRead[String(channelId)];
            const lastReadIndex = lastRead && lastRead.messageId
                ? messages.findIndex(m => String(m.id) === String(lastRead.messageId))
                : -1;
            return window.MessageVirtualList.renderWindow(
                list,
                messages,
                (msg, all, index, h) => this.createMessageElement(msg, all, index, h, replyIndex),
                window.MessageVirtualList.measure(container),
                { handlers, lastReadIndex, channelId, container },
            );
        }
        if (window.MessageVirtualList) window.MessageVirtualList.clear(list);

        const INITIAL_RENDER_COUNT = 100;
        const totalCount = messages.length;
        const startIndex = Math.max(0, totalCount - INITIAL_RENDER_COUNT);
        const fragment = document.createDocumentFragment();

        // Find last read position for the last-read divider
        const lastReadInfo = AppState.lastRead[String(channelId)];
        let lastReadIndex = -1;
        if (lastReadInfo && lastReadInfo.messageId) {
            lastReadIndex = messages.findIndex(m => String(m.id) === String(lastReadInfo.messageId));
        }

        if (startIndex > 0) {
            const placeholder = document.createElement("div");
            placeholder.className = "messages-load-more-placeholder";
            setSafeInnerHtml(placeholder, `<button class="btn-load-more">Load older messages (${escapeHtml(String(startIndex))})</button>`);
            placeholder.querySelector('button').onclick = () => this.renderFullConversation(channelId, handlers);
            fragment.appendChild(placeholder);
        }

        // Insert last-read divider
        let dividerInserted = false;
        messages.slice(startIndex).forEach((msg, i) => {
            const globalIndex = startIndex + i;
            if (!dividerInserted && lastReadIndex >= 0 && globalIndex > lastReadIndex) {
                const divider = document.createElement("div");
                divider.className = "last-read-divider";
                divider.setAttribute("role", "separator");
                divider.setAttribute("aria-label", "New messages");
                setSafeInnerHtml(divider, '<span class="last-read-label">— New —</span>');
                fragment.appendChild(divider);
                dividerInserted = true;
            }
            const el = this.createMessageElement(msg, messages, globalIndex, handlers, replyIndex);
            fragment.appendChild(el);
        });

        list.innerHTML = "";
        list.appendChild(fragment);
        stampCompactGroupLast(list);
    },

    /**
     * Render the full conversation with compact message support.
     */
    renderFullConversation(channelId, handlers) {
        const now = Date.now();
        if (now - (this._lastRenderTime || 0) < (this.RENDER_THROTTLE_MS || 500)) return;
        this._lastRenderTime = now;

        const list = document.getElementById("messages-list");
        const messages = AppState.messages[channelId] || [];
        if (!list || messages.length === 0) return;
        const replyIndex = buildReplyIndex(channelId, messages);

        const lastReadInfo = AppState.lastRead[String(channelId)];
        let lastReadIndex = -1;
        if (lastReadInfo && lastReadInfo.messageId) {
            lastReadIndex = messages.findIndex(m => String(m.id) === String(lastReadInfo.messageId));
        }

        const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (readStorage('plexichat-compact-messages-enabled') !== 'false');

        const html = [];
        messages.forEach((msg, i) => {
            // Insert last-read divider before the first unread message
            if (lastReadIndex >= 0 && i === lastReadIndex + 1) {
                html.push('<div class="last-read-divider" role="separator" aria-label="New messages"><span class="last-read-label">— New —</span></div>');
            }
            const shouldCompact = compactEnabled && shouldCompactMessage(messages, i);
            html.push(this.createMessageHTML(msg, shouldCompact, replyIndex));
        });
        setSafeInnerHtml(list, html.join(""));
        stampCompactGroupLast(list);

        const messageById = new Map(messages.map((m) => [String(m.id), m]));
        list.querySelectorAll(".message").forEach((el) => {
            const msgId = el.dataset.messageId;
            const msg = messageById.get(String(msgId));
            if (msg && handlers && typeof handlers.setupMessageEventHandlers === 'function') {
                handlers.setupMessageEventHandlers(el, msg);
            }
            const avatarEl = el.querySelector('.message-avatar');
            if (avatarEl && msg && typeof loadAvatarByUserId === 'function') {
                loadAvatarByUserId(avatarEl, msg.author_id);
            }
            if (msg && typeof MessageUI !== 'undefined' && typeof MessageUI.hydrateMessageAuthor === 'function') {
                MessageUI.hydrateMessageAuthor(el, msg);
            }
            if (msg) this.labelMessageRow(el, msg);
        });
    },

    /**
     * Give a rendered row its accessible name (see messageRowLabel).
     * Shared with MessageUI's element builder, which renders the same rows.
     */
    labelMessageRow(el, message) {
        if (!el || !message) return;
        el.setAttribute('aria-label', messageRowLabel(el, message));
    },

    /**
     * Markup for an empty channel. Shared with MessageUI's element builder so
     * both render paths show the same state.
     */
    emptyStateHTML() {
        return emptyMessagesHtml();
    },

    /**
     * A message generated by the service rather than a user: joins, leaves,
     * renames and similar events. Backend rows carry `author_id = 0` plus a
     * `metadata.system` flag; the message_type check covers synthetic payloads
     * that have not been through the response mapper.
     * @param {Object} message
     */
    isSystemMessage(message) {
        if (!message) return false;
        if (message.metadata?.system === true) return true;
        if (String(message.message_type || "").toLowerCase() === "system") return true;
        return String(message.author_id) === "0";
    },

    /**
     * Accessible name for the read-receipt tick. The tick is an icon-only
     * control (it opens the readers list), so it needs an explicit name.
     * @param {number} count
     * @param {string} names comma-joined reader names, may be empty
     */
    readReceiptLabel(count, names) {
        if (names) return `Read by ${names}. Open the list of readers`;
        const people = count === 1 ? "1 person" : `${count} people`;
        return `Read by ${people}. Open the list of readers`;
    },

    /**
     * Accessible name for the avatar presence dot. The in-place presence
     * refresh reuses this helper so a live status change cannot leave the
     * retained dot's aria-label naming the previous status.
     * @param {string} status allowlisted presence class token
     */
    presenceDotLabel(status) {
        return presenceDotLabel(status);
    },

    /**
     * Accessible name for the inert sent/delivery-status tick. Unlike the read
     * tick these are plain glyphs with no readers list to open, but they are
     * still the only way a screen-reader user can tell how far their message
     * progressed. Kept here beside readReceiptLabel so both render paths
     * (initial row build and live status update) share the same wording.
     * @param {'sent'|'delivered'} state
     */
    deliveryStatusLabel(state) {
        return state === 'delivered' ? 'Delivered' : 'Sent';
    },

    /**
     * Create a DOM element for a single message.
     */
    createMessageElement(msg, messages, globalIndex, handlers, replyIndex = null) {
        const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (readStorage('plexichat-compact-messages-enabled') !== 'false');
        const shouldCompact = compactEnabled && shouldCompactMessage(messages, globalIndex);

        const temp = document.createElement("div");
        setSafeInnerHtml(temp, this.createMessageHTML(msg, shouldCompact, replyIndex));
        const el = temp.firstElementChild;
        if (shouldCompact && isCompactGroupLast(messages, globalIndex)) {
            el.classList.add('message-compact-group-last');
        }

        if (handlers && typeof handlers.setupMessageEventHandlers === 'function') {
            handlers.setupMessageEventHandlers(el, msg);
        }

        const avatarEl = el.querySelector('.message-avatar');
        if (avatarEl && typeof loadAvatarByUserId === 'function') {
            loadAvatarByUserId(avatarEl, msg.author_id);
        }
        this.labelMessageRow(el, msg);
        return el;
    },

    /**
     * Generate HTML for a single message.
     */
    createMessageHTML(message, shouldCompact = false, replyIndex = null) {
        // Tombstone rendering is flag-driven only: a user typing "Message
        // deleted by user" or "Message removed by Automod" is never affected.
        const isDeletedTombstone = message.deleted === true;
        const isAutoModTombstone =
            !isDeletedTombstone &&
            !!(message.metadata && message.metadata.automod_removed === true);
        if (isDeletedTombstone || isAutoModTombstone) {
            return this.renderTombstoneHTML(message, isAutoModTombstone);
        }
        if (this.isSystemMessage(message)) {
            return this.renderSystemMessageHTML(message);
        }

        const isOwn = String(message.author_id) === String(AppState.currentUser?.id || AppState.currentUser?.user_id);
        const edited = message.edited_at ? '<span class="message-edited">(edited)</span>' : "";

        let replyRef = "";
        if (message.reply_to_id) {
            const channelId = message.channel_id || AppState.currentChannel?.id;
            // The per-render index resolves the target in O(1) instead of
            // scanning the whole channel once per reply. Only use it when it
            // was built for this exact channel; otherwise (direct/legacy
            // callers, or an inconsistent payload pointing at another channel)
            // fall back to the original lookup so the result is unchanged.
            const replyMsg = replyIndex && replyIndex.channelId === String(channelId)
                ? replyIndex.byId.get(String(message.reply_to_id))
                : AppState.messages[channelId]?.find(m => String(m.id) === String(message.reply_to_id));
            const replyId = escapeAttribute(String(message.reply_to_id ?? ''));
            // A <button> so the reference is keyboard-reachable; it jumps to
            // the original message on click (see setupMessageEventHandlers).
            if (replyMsg) {
                const replyAuthor = replyMsg.author_username || "Unknown";
                replyRef = `<button type="button" class="message-reply-ref" data-reply-id="${replyId}" aria-label="${escapeAttribute(`Jump to the message from ${replyAuthor}`)}">
                <i class="ph ph-arrow-bend-left-up" aria-hidden="true"></i>
                <span class="reply-author">${escapeHtml(replyAuthor)}</span>
                <span class="reply-preview">${escapeHtml((replyMsg.content || "").substring(0, 50))}${replyMsg.content?.length > 50 ? "..." : ""}</span>
            </button>`;
            } else {
                replyRef = `<button type="button" class="message-reply-ref" data-reply-id="${replyId}" aria-label="Load the original message">
                <i class="ph ph-arrow-bend-left-up" aria-hidden="true"></i>
                <span class="reply-preview reply-not-loaded">Click to load original message</span>
            </button>`;
            }
        }

        let reactions = "";
        // NOTE: bot-tag and interactive-component rendering were removed:
        // MessageResponse payloads never carry webhook_id/bot/components
        // fields, so those branches were permanently inert in this family.
        if (message.reactions && message.reactions.length > 0) {
            reactions = `<div class="message-reactions" role="group" aria-label="${escapeAttribute(REACTION_GROUP_LABEL)}">
                ${message.reactions.map(r => {
                    // Use the statically imported implementation. The previous
                    // guard tested this import (`typeof escapeAttribute ===
                    // "function"`) but then called the unrelated
                    // `window.escapeAttribute` bridge, so rendering a reaction
                    // threw wherever that bridge was absent — and the fallback
                    // escaped for HTML text instead of an attribute value.
                    const safeEmoji = escapeAttribute(r.emoji);
                    const count = Number(r.count) || 0;
                    const isMine = r.me === true;
                    // A chip is a real <button>: reactions used to be bare divs
                    // with a click listener, so they were unreachable by keyboard
                    // and announced no state. aria-pressed mirrors the "me"
                    // highlight for assistive tech.
                    return `
                    <button type="button" class="reaction${isMine ? " me" : ""}" data-emoji="${safeEmoji}" aria-pressed="${isMine}" aria-label="${escapeAttribute(reactionChipLabel(r.emoji, count, isMine))}">
                        <span class="reaction-emoji" aria-hidden="true">${this.renderEmoji(r.emoji, r.url)}</span>
                        <span class="reaction-count">${count}</span>
                    </button>`;
                }).join("")}
            </div>`;
        }

        const authorName = message.author_username || "Unknown User";
        const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(authorName) : authorName.charAt(0).toUpperCase();
        const displayAuthorId = isOwn ? (AppState.currentUser?.id || AppState.currentUser?.user_id || message.author_id) : message.author_id;
        const avatarColor = getAvatarColor(displayAuthorId);
        const authorPresence = typeof window.getAuthorPresence === 'function' ? window.getAuthorPresence(displayAuthorId) : "offline";
        // Server-controlled presence reaches a CSS class attribute below.
        // escapeAttribute stops attribute breakout but not extra class tokens
        // (spaces survive), so normalise to the allowlisted statuses first —
        // the same guard members.js/user-panel.js apply to the same payload.
        const presenceClass = sanitizePresenceClass(authorPresence || "offline");
        const isSystem = String(message.author_id) === "0";
        const actuallyCompact = shouldCompact && !isSystem;
        const compactClass = actuallyCompact ? " message-compact" : "";
        // Only compact rows render the gutter hover timestamp; building it
        // eagerly paid a formatTimestamp + absolute-title format on every
        // full row for a string that was then discarded.
        const hoverTimestampHtml = actuallyCompact ? `<div class="message-gutter-compact"><span class="message-hover-timestamp"${timestampTitleAttr(message.created_at)}>${escapeHtml(formatTimestamp(message.created_at, true))}</span></div>` : "";

        // Inline artifact card: render a rich, distinct block when the message
        // carries the "artifact" message type (or references an artifact id).
        if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.isArtifactMessage(message)) {
            const inlineCard = ArtifactsPane.renderInlineArtifactCard(message);
            return `
                <div class="message message-artifact${actuallyCompact ? " message-compact" : ""}" role="article" aria-roledescription="Message" tabindex="0" data-message-id="${escapeAttribute(String(message.id ?? ''))}" data-author-id="${escapeAttribute(String(message.author_id ?? ''))}" data-artifact-id="${escapeAttribute(String(message.metadata?.artifact_id || ''))}">
                    ${!actuallyCompact ? `
                    <div class="message-avatar clickable-avatar" style="background: ${escapeHtml(avatarColor)}" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">
                        <span class="avatar-initials">${escapeHtml(initials)}</span>
                        <span class="presence-dot ${escapeAttribute(presenceClass)}" role="img" aria-label="${escapeAttribute(presenceDotLabel(presenceClass))}"></span>
                    </div>
                    ` : hoverTimestampHtml}
                    <div class="message-content">
                        ${replyRef}
                        ${!actuallyCompact ? `
                        <div class="message-header">
                            <span class="message-author clickable-author" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">${escapeHtml(message.author_username || "Unknown User")}</span>
                            <span class="message-timestamp"${timestampTitleAttr(message.created_at)}>${escapeHtml(formatTimestamp(message.created_at))}</span>
                        </div>
                        ` : ""}
                        ${inlineCard}
                        ${reactions}
                    </div>
                    ${messageActionsHtml()}
                </div>
            `;
        }

        return `
            <div class="message${compactClass}" role="article" aria-roledescription="Message" tabindex="0" data-message-id="${escapeAttribute(String(message.id ?? ''))}" data-author-id="${escapeAttribute(String(message.author_id ?? ''))}">
                ${!actuallyCompact ? `
                <div class="message-avatar clickable-avatar" style="background: ${escapeHtml(avatarColor)}" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">
                    <span class="avatar-initials">${escapeHtml(initials)}</span>
                    <span class="presence-dot ${escapeAttribute(presenceClass)}" role="img" aria-label="${escapeAttribute(presenceDotLabel(presenceClass))}"></span>
                </div>
                ` : hoverTimestampHtml}
                <div class="message-content">
                    ${replyRef}
                    ${!actuallyCompact ? `
                    <div class="message-header">
                        <span class="message-author clickable-author" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">${escapeHtml(message.author_username || "Unknown User")}</span>
                        <span class="message-timestamp"${timestampTitleAttr(message.created_at)}>${escapeHtml(formatTimestamp(message.created_at))}</span>
                        ${(() => {
                        if (!isOwn || isSystem) return "";
                        if (AppState.messagingSettings?.read_receipts_enabled === false) return "";
                        const readCount = message.read_by?.length || message.read_count || 0;
                        const deliveryCount = message.delivery_count || 0;
                        // Keep the names raw and escape at the attribute: escaping
                        // here as well made the aria-label doubly escaped, so
                        // `Tom & Jerry` was announced as "Tom and amp Jerry".
                        const readerNames = getReaderNames(message);
                        const readerInfo = readerNames ? ` title="Read by: ${escapeAttribute(readerNames)}"` : '';
                        if (readCount > 0) return `<button type="button" class="status-icon read"${readerInfo} aria-label="${escapeAttribute(this.readReceiptLabel(readCount, readerNames))}"><i class="ph ph-checks" aria-hidden="true"></i></button>`;
                        if (deliveryCount > 0) return `<button type="button" class="status-icon delivered" disabled aria-label="${escapeAttribute(this.deliveryStatusLabel('delivered'))}"><i class="ph ph-checks" aria-hidden="true"></i></button>`;
                        return `<button type="button" class="status-icon sent" disabled aria-label="${escapeAttribute(this.deliveryStatusLabel('sent'))}"><i class="ph ph-check" aria-hidden="true"></i></button>`;
                    })()}</div>
                    ` : ""}
                    <div class="message-text">${this.getParsedContent(message)}${edited}</div>
                    ${(() => {
                    if (!message.attachments || message.attachments.length === 0) return "";
                    const content = message.content || "";
                    const rendered = message.attachments
                        .filter(att => !content.includes(att.url))
                        .map(att => this.renderAttachment(att.filename, att.url, att.hash, att.size))
                        .join("");
                    return rendered ? `<div class="message-attachments">${rendered}</div>` : "";
                })()}
                    ${this.renderPoll(message)}
                    ${(() => {
                    // Honor server-side embed suppression: when the
                    // message is marked suppressed (metadata flag or
                    // explicit list), metadata embeds must not render.
                    if (message.embeds_suppressed) return "";
                    if (message.metadata?.embeds_suppressed) return '<div class="message-embed-suppressed-note">Embeds suppressed</div>';
                    return this.renderEmbeds(message.embeds, isOwn);
                })()}
                    ${reactions}
                </div>
                ${messageActionsHtml({ own: isOwn })}
            </div>
        `;
    },

    /**
     * Render a service event as a centered, non-interactive row. System rows
     * have no author to hydrate (id 0), so the normal row layout would show
     * an "Unknown User" avatar and offer reply/react actions that the service
     * rejects.
     * @param {Object} message
     */
    renderSystemMessageHTML(message) {
        const eventType = String(message.metadata?.event_type || "").toLowerCase();
        const icon = escapeAttribute(SYSTEM_EVENT_ICONS[eventType] || DEFAULT_SYSTEM_ICON);
        const text = message.content || "Conversation updated";
        const time = formatTimestamp(message.created_at, true);
        const timeHtml = time ? `<span class="message-system-time"${timestampTitleAttr(message.created_at)}>${escapeHtml(time)}</span>` : "";
        return `
            <div class="message message-system" role="note" data-message-id="${escapeAttribute(String(message.id ?? ''))}" data-author-id="${escapeAttribute(String(message.author_id ?? ''))}" data-event-type="${escapeAttribute(eventType)}">
                <div class="message-system-inner">
                    <i class="ph ${icon} message-system-icon" aria-hidden="true"></i>
                    <span class="message-system-text">${escapeHtml(text)}</span>
                    ${timeHtml}
                </div>
            </div>
        `;
    },

    /**
     * Render a deleted / AutoMod-removed message tombstone.
     * @param {Object} message
     * @param {boolean} isAutoMod true for "removed by Automod", false for "deleted by user"
     */
    renderTombstoneHTML(message, isAutoMod) {
        const authorName = message.author_username || "Unknown User";
        const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(authorName) : authorName.charAt(0).toUpperCase();
        const avatarColor = getAvatarColor(message.author_id);
        const label = escapeHtml(isAutoMod ? "Message removed by Automod" : "Message deleted by user");

        let auditLink = "";
        if (isAutoMod && this._canViewAutoModAudit()) {
            const violationId = message.metadata?.automod_violation_id;
            if (violationId) {
                auditLink = `<button type="button" class="automod-audit-link" data-violation-id="${escapeAttribute(String(violationId))}">View audit log</button>`;
            }
        }

        return `
            <div class="message message-tombstone${isAutoMod ? " message-tombstone-automod" : " message-tombstone-deleted"}" role="article" aria-roledescription="Message" tabindex="0" data-message-id="${escapeAttribute(String(message.id ?? ''))}" data-author-id="${escapeAttribute(String(message.author_id ?? ''))}">
                <div class="message-avatar clickable-avatar" style="background: ${escapeHtml(avatarColor)}" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">
                    <span class="avatar-initials">${escapeHtml(initials)}</span>
                    <span class="presence-dot offline" role="img" aria-label="${escapeAttribute(presenceDotLabel('offline'))}"></span>
                </div>
                <div class="message-content">
                    <div class="message-header">
                        <span class="message-author clickable-author" data-user-id="${escapeAttribute(String(message.author_id ?? ''))}">${escapeHtml(authorName)}</span>
                        <span class="message-timestamp"${timestampTitleAttr(message.created_at)}>${escapeHtml(formatTimestamp(message.created_at))}</span>
                    </div>
                    <div class="message-tombstone-text">
                        <i class="ph ${isAutoMod ? "ph-shield-warning" : "ph-trash"}"></i>
                        <span class="tombstone-label">${label}</span>
                        ${auditLink}
                    </div>
                </div>
            </div>
        `;
    },

    /**
     * Whether the current viewer may open the AutoMod audit-log link.
     * Only server.moderation/automod managers and administrators see it.
     */
    _canViewAutoModAudit() {
        try {
            const serverId = AppState.currentServer?.id;
            if (!serverId) return false;
            if (typeof hasPermission === 'function' && window.hasPermission(serverId, 'server.automod')) return true;
            if (typeof hasPermission === 'function' && window.hasPermission(serverId, 'administrator')) return true;
        } catch { /* ignore */ }
        return false;
    },

    /**
     * Render attachments (images, video, audio, text, PDF, files).
     * Rich variant: image report overlay, text previews, clickable PDF card.
     *
     * `size` is the byte count supplied by the upload path (`att.size`); it was
     * previously dropped here, so a received file only ever showed its name and
     * the user had no idea of its weight before committing to a download. The
     * hint is derived purely from its arguments -- no account-scoped state is
     * cached -- so switching accounts can never leak one account's metadata.
     */
    renderAttachment(filename, url, hash = null, size = null) {
        const ext = filename.split(".").pop().toLowerCase();
        const { image: imageExts, video: videoExts, audio: audioExts, text: textExts, pdf: pdfExts } = getAttachmentExtSets();
        const resolvedUrl = this._normalizeMediaUrl(url);

        const downloadUrl = resolvedUrl + (resolvedUrl.includes("?") ? "&" : "?") + "download=1";
        const attrUrl = sanitizeUrl(resolvedUrl) || '#';
        const attrDownloadUrl = sanitizeUrl(downloadUrl) || '#';
        const attrHash = hash ? escapeAttribute(hash) : '';
        const safeFilename = escapeHtml(filename);
        const uniqueId = "media-" + Math.random().toString(36).substr(2, 9);
        const metaLabel = formatAttachmentMeta(filename, size);
        const metaHtml = metaLabel
            ? `<small class="attachment-meta" title="${escapeAttribute(metaLabel)}">${escapeHtml(metaLabel)}</small>`
            : "";
        const transcriptBtnHtml = mediaTranscriptButtonMarkup();

        if (imageExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'img'); }, 0);
            return sanitizeMessageHtml(`<div class="attachment attachment-image" data-attachment-url="${escapeAttribute(attrUrl)}" data-attachment-filename="${safeFilename}" data-attachment-hash="${attrHash}">
                <a href="${escapeAttribute(attrUrl)}" target="_blank" rel="noopener noreferrer" class="attachment-preview-link" aria-label="${escapeAttribute(attachmentPreviewLabel(filename))}"><img id="${uniqueId}" src="" alt="${safeFilename}" loading="lazy" class="attachment-preview loading"></a>
                <div class="attachment-actions-overlay"><button class="attachment-report-btn" title="Report Image" aria-label="Report Image" data-url="${escapeAttribute(attrUrl)}"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6h-5.6z"/></svg></button></div>
                <div class="attachment-footer"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>${metaHtml}<a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download-btn" title="Download" aria-label="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div>
            </div>`);
        } else if (videoExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'video'); }, 0);
            return sanitizeMessageHtml(`<div class="attachment attachment-video" data-attachment-hash="${attrHash}"><video id="${uniqueId}" controls preload="metadata" aria-label="${escapeAttribute(attachmentMediaLabel(filename, 'video'))}" class="attachment-preview loading"></video><div class="attachment-footer"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a>${metaHtml}${transcriptBtnHtml}<a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download-btn" aria-label="${escapeAttribute(attachmentDownloadLabel(filename))}" title="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div>`);
        } else if (audioExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'audio'); }, 0);
            return sanitizeMessageHtml(`<div class="attachment attachment-audio" data-attachment-hash="${attrHash}"><div class="audio-preview-container"><div class="audio-icon"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg></div><div class="audio-info"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a>${metaHtml}${transcriptBtnHtml}<audio id="${uniqueId}" controls preload="metadata" aria-label="${escapeAttribute(attachmentMediaLabel(filename, 'audio'))}" class="loading"></audio></div><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download-btn" aria-label="${escapeAttribute(attachmentDownloadLabel(filename))}" title="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div>`);
        } else if (textExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'text'); }, 0);
            return sanitizeMessageHtml(`<div class="attachment attachment-text" data-attachment-hash="${attrHash}"><div class="text-preview-header"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a>${metaHtml}<a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="text-download-btn" aria-label="${escapeAttribute(attachmentDownloadLabel(filename))}" title="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div><pre class="text-preview-content" id="${uniqueId}"><code>Loading...</code></pre></div>`);
        } else if (pdfExts.includes(ext)) {
            return sanitizeMessageHtml(`<div class="attachment attachment-pdf" title="Click to preview PDF" data-attachment-hash="${attrHash}"><div class="pdf-preview-card"><div id="${uniqueId}" class="pdf-icon clickable-pdf" role="button" tabindex="0" aria-label="${escapeAttribute(attachmentPdfPreviewLabel(filename))}" data-url="${escapeAttribute(attrUrl)}" data-filename="${safeFilename}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z"/></svg></div><div class="pdf-info"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a>${metaHtml}<a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="pdf-download" aria-label="${escapeAttribute(attachmentDownloadLabel(filename))}" title="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div></div>`);
        } else {
            return sanitizeMessageHtml(`<div class="attachment attachment-file" data-attachment-hash="${attrHash}"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zm-3-7v4h-2v-4H9l4-4 4 4h-4z"/></svg><span>${safeFilename}</span>${metaHtml}</a></div>`);
        }
    },

    _normalizeMediaUrl(url) {
        if (!url) return url;
        const trimmed = String(url).trim();
        // The WHATWG URL parser silently strips ASCII control characters
        // (tab, newline, carriage return, ...) from a URL *before* resolving
        // it. A payload such as "/\t/evil.example/x.png" therefore has its
        // tab removed by `sanitizeUrl`'s `new URL(value, origin)` and becomes
        // the off-site authority "//evil.example/x.png", even though the
        // leading-separator guard below only sees "/\t" and mistakes it for
        // a relative path. MessageParser._isSafeUrl already rejects raw
        // control characters; apply the same rule here so an
        // attacker-controlled attachment/sticker URL cannot smuggle an
        // off-site resource or navigation past the scheme gate.
        for (let i = 0; i < trimmed.length; i += 1) {
            const code = trimmed.charCodeAt(i);
            if (code <= 0x1F || code === 0x7F) return '';
        }
        // Scheme allow-list (mirrors MessageParser._isSafeUrl): reject
        // javascript:/data:/vbscript: payloads before any rewriting so a
        // hostile attachment URL can never reach a ``src``/``href``
        // attribute or the secure-media proxy.  An empty string tells
        // the caller "do not render".
        const lower = trimmed.toLowerCase();
        // Reject protocol-relative URLs explicitly: "/" is in the allow list
        // and "//host/path".startsWith("/") is true, so without this guard
        // "//evil.com/x" survived to a src/href when no apiBase was set.
        //
        // A browser's URL parser treats a backslash as a forward slash for
        // http(s), so "/\host", "\/host" and "\\host" are the same
        // off-site authority form as "//host" — reject a leading pair drawn
        // from both separators. (Same rule as
        // plexiscribe/collaboration.js::isSafeUrl.)
        if (/^[/\\][/\\]/.test(trimmed)) return '';
        if (!this._ALLOWED_URL_SCHEMES.some((scheme) => lower.startsWith(scheme))) return '';
        const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
        let resolvedUrl = trimmed;
        if (apiBase && resolvedUrl.includes("tail79f345.ts.net")) {
            try { const parsed = new URL(resolvedUrl); resolvedUrl = `${apiBase}${parsed.pathname}${parsed.search}`; } catch { return ''; }
        }
        if (apiBase && (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/"))) {
            resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
        }
        // Re-validate the lifted URL against the allow-list in case a
        // misconfigured apiBase introduced an unsafe scheme or reintroduced a
        // protocol-relative form (including its backslash spellings).
        const liftedLower = resolvedUrl.toLowerCase();
        if (/^[/\\][/\\]/.test(resolvedUrl)) return '';
        if (!this._ALLOWED_URL_SCHEMES.some((scheme) => liftedLower.startsWith(scheme))) return '';
        return resolvedUrl;
    },

    _ALLOWED_URL_SCHEMES: ["http:", "https:", "mailto:", "/"],

    // Bounded memo of parsed message content. Keyed by message id + edit
    // revision (edited_at, falling back to created_at) so edits re-parse, with
    // the source string stored alongside to catch late content changes (e.g.
    // decryption) that do not bump the revision.
    CONTENT_CACHE_MAX: 256,
    _contentCache: null,

    contentRevision(message) {
        const revision = message ? (message.edited_at ?? message.created_at ?? '') : '';
        return String(revision);
    },

    contentCacheKey(message) {
        const id = message && message.id != null ? String(message.id) : '';
        return `${id}|${this.contentRevision(message)}`;
    },

    // Content containing these tokens makes the parser allocate random
    // placeholder ids and schedule media/embed timers. Caching that HTML would
    // strand the timers on a detached node, so it is parsed fresh each time.
    isCacheableContent(content) {
        if (!content) return true;
        return !/\[Attachment:/.test(content)
            && !/\/invite\//.test(content)
            && !/https?:\/\/[^\s<"']+\.(?:jpg|jpeg|png|gif|webp)/i.test(content)
            && !/&lt;a?:[a-zA-Z0-9_]+:\d+&gt;/.test(content);
    },

    getParsedContent(message) {
        if (!this._contentCache) this._contentCache = new Map();
        const cache = this._contentCache;
        const source = (message && message.content) || '';
        const key = this.contentCacheKey(message);
        const hit = cache.get(key);
        if (hit && hit.source === source) return hit.html;

        const html = this.renderMessageContent(source);
        if (this.isCacheableContent(source)) {
            const max = Number(this.CONTENT_CACHE_MAX) > 0 ? Number(this.CONTENT_CACHE_MAX) : 256;
            if (cache.size >= max) {
                const oldest = cache.keys().next().value;
                if (oldest !== undefined) cache.delete(oldest);
            }
            cache.set(key, { source, html });
        }
        return html;
    },

    clearContentCache() {
        if (this._contentCache) this._contentCache.clear();
    },

    // Delegate to MessageParser for content rendering
    renderMessageContent(content) {
        if (typeof MessageParser !== 'undefined' && MessageParser.renderMessageContent) {
            return MessageParser.renderMessageContent(content);
        }
        if (!content) return "";
        return escapeHtml(content);
    },

    // Delegate to MessageParser for emoji rendering
    renderEmoji(emojiStr, url = null) {
        if (typeof MessageParser !== 'undefined' && MessageParser.renderEmoji) {
            return MessageParser.renderEmoji(emojiStr, url);
        }
        return emojiStr;
    },

    // Delegate poll rendering to MessageParser
    renderPoll(message) {
        if (typeof MessageParser !== 'undefined' && MessageParser.renderPoll) {
            return MessageParser.renderPoll(message);
        }
        return '';
    },

    // Delegate embed rendering to MessageParser
    renderEmbeds(embeds, isOwn = false) {
        if (typeof MessageParser !== 'undefined' && MessageParser.renderEmbeds) {
            return MessageParser.renderEmbeds(embeds, isOwn);
        }
        return '';
    },

    // Delegate secure media to MessageParser
    loadSecureMedia(id, url, type, retryCount = 0) {
        if (typeof MessageParser !== 'undefined' && MessageParser.loadSecureMedia) {
            return MessageParser.loadSecureMedia(id, url, type, retryCount);
        }
    }
};

// Attach to window
window.MessageRenderer = MessageRenderer;

export { MessageRenderer };
