/**
 * Message Renderer Module
 * Direct DOM placement, message items, time-grouping, attachments, embeds, and polls.
 * Extracted from message-ui.js
 */

import { escapeAttribute, sanitizeUrl } from '../../ui/sanitize.js';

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

        const list = document.getElementById("messages-list");
        if (!list) return;

        const messages = AppState.messages[channelId] || [];
        if (messages.length === 0) {
            list.innerHTML = '<div class="no-messages">No messages yet. Start the conversation!</div>';
            return;
        }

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
            placeholder.innerHTML = `<button class="btn-load-more">Load older messages (${startIndex})</button>`;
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
                divider.innerHTML = '<span class="last-read-label">— New —</span>';
                fragment.appendChild(divider);
                dividerInserted = true;
            }
            const el = this.createMessageElement(msg, messages, globalIndex, handlers);
            fragment.appendChild(el);
        });

        list.innerHTML = "";
        list.appendChild(fragment);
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

        const lastReadInfo = AppState.lastRead[String(channelId)];
        let lastReadIndex = -1;
        if (lastReadInfo && lastReadInfo.messageId) {
            lastReadIndex = messages.findIndex(m => String(m.id) === String(lastReadInfo.messageId));
        }

        const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (localStorage.getItem('plexichat-compact-messages-enabled') !== 'false');
        const COMPACT_THRESHOLD = 5 * 60 * 1000;

        const html = [];
        messages.forEach((msg, i) => {
            // Insert last-read divider before the first unread message
            if (lastReadIndex >= 0 && i === lastReadIndex + 1) {
                html.push('<div class="last-read-divider"><span class="last-read-label">— New —</span></div>');
            }
            let shouldCompact = false;
            if (compactEnabled && i > 0) {
                const prev = messages[i - 1];
                const timeDiff = Math.abs(new Date(msg.created_at) - new Date(prev.created_at));
                if (String(msg.author_id) === String(prev.author_id) && timeDiff < COMPACT_THRESHOLD && !msg.reply_to_id) {
                    shouldCompact = true;
                }
            }
            html.push(this.createMessageHTML(msg, shouldCompact));
        });
        list.innerHTML = html.join("");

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
        });
    },

    /**
     * Create a DOM element for a single message.
     */
    createMessageElement(msg, messages, globalIndex, handlers) {
        const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (localStorage.getItem('plexichat-compact-messages-enabled') !== 'false');
        let shouldCompact = false;
        const COMPACT_THRESHOLD = 5 * 60 * 1000;
        if (compactEnabled && globalIndex > 0) {
            const prev = messages[globalIndex - 1];
            const timeDiff = Math.abs(new Date(msg.created_at) - new Date(prev.created_at));
            if (String(msg.author_id) === String(prev.author_id) && timeDiff < COMPACT_THRESHOLD && !msg.reply_to_id) {
                shouldCompact = true;
            }
        }

        const temp = document.createElement("div");
        temp.innerHTML = this.createMessageHTML(msg, shouldCompact);
        const el = temp.firstElementChild;

        if (handlers && typeof handlers.setupMessageEventHandlers === 'function') {
            handlers.setupMessageEventHandlers(el, msg);
        }

        const avatarEl = el.querySelector('.message-avatar');
        if (avatarEl && typeof loadAvatarByUserId === 'function') {
            loadAvatarByUserId(avatarEl, msg.author_id);
        }
        return el;
    },

    /**
     * Generate HTML for a single message.
     */
    createMessageHTML(message, shouldCompact = false) {
        // Tombstone rendering is flag-driven only: a user typing "Message
        // deleted by user" or "Message removed by Automod" is never affected.
        const isDeletedTombstone = message.deleted === true;
        const isAutoModTombstone =
            !isDeletedTombstone &&
            !!(message.metadata && message.metadata.automod_removed === true);
        if (isDeletedTombstone || isAutoModTombstone) {
            return this.renderTombstoneHTML(message, isAutoModTombstone);
        }

        const isOwn = String(message.author_id) === String(AppState.currentUser?.id || AppState.currentUser?.user_id);
        const edited = message.edited_at ? '<span class="message-edited">(edited)</span>' : "";

        let replyRef = "";
        if (message.reply_to_id) {
            const channelId = message.channel_id || AppState.currentChannel?.id;
            const replyMsg = AppState.messages[channelId]?.find(m => String(m.id) === String(message.reply_to_id));
            if (replyMsg) {
                replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                <i class="ph ph-arrow-bend-left-up"></i>
                <span class="reply-author">${escapeHtml(replyMsg.author_username || "Unknown")}</span>
                <span class="reply-preview">${escapeHtml((replyMsg.content || "").substring(0, 50))}${replyMsg.content?.length > 50 ? "..." : ""}</span>
            </div>`;
            } else {
                replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                <i class="ph ph-arrow-bend-left-up"></i>
                <span class="reply-preview reply-not-loaded">Click to load original message</span>
            </div>`;
            }
        }

        let reactions = "";
        let components = "";
        if (message.components && message.components.length > 0 && typeof BotInteractionHandler !== 'undefined') {
            components = BotInteractionHandler.renderComponents(message.components);
        }
        if (message.reactions && message.reactions.length > 0) {
            reactions = `<div class="message-reactions">
                ${message.reactions.map(r => `
                    <div class="reaction${r.me ? " me" : ""}" data-emoji="${r.emoji}">
                        <span class="reaction-emoji">${this.renderEmoji(r.emoji, r.url)}</span>
                        <span class="reaction-count">${r.count}</span>
                    </div>
                `).join("")}
            </div>`;
        }

        const authorName = message.author_username || "Unknown User";
        const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(authorName) : authorName.charAt(0).toUpperCase();
        const displayAuthorId = isOwn ? (AppState.currentUser?.id || AppState.currentUser?.user_id || message.author_id) : message.author_id;
        const avatarColor = getAvatarColor(displayAuthorId);
        const authorPresence = typeof window.getAuthorPresence === 'function' ? window.getAuthorPresence(displayAuthorId) : "offline";
        const presenceClass = authorPresence || "offline";
        const isSystem = String(message.author_id) === "0";
        const actuallyCompact = shouldCompact && !isSystem;
        const compactClass = actuallyCompact ? " message-compact" : "";
        const hoverTimestampHtml = `<div class="message-gutter-compact"><span class="message-hover-timestamp">${formatTimestamp(message.created_at, true)}</span></div>`;

        // Inline artifact card: render a rich, distinct block when the message
        // carries the "artifact" message type (or references an artifact id).
        if (typeof ArtifactsPane !== 'undefined' && ArtifactsPane.isArtifactMessage(message)) {
            const inlineCard = ArtifactsPane.renderInlineArtifactCard(message);
            return `
                <div class="message message-artifact${actuallyCompact ? " message-compact" : ""}" data-message-id="${message.id}" data-author-id="${message.author_id}" data-artifact-id="${escapeHtml(message.metadata?.artifact_id || '')}">
                    ${!actuallyCompact ? `
                    <div class="message-avatar clickable-avatar" style="background: ${avatarColor}" data-user-id="${message.author_id}">
                        <span class="avatar-initials">${initials}</span>
                        <span class="presence-dot ${presenceClass}"></span>
                    </div>
                    ` : hoverTimestampHtml}
                    <div class="message-content">
                        ${replyRef}
                        ${!actuallyCompact ? `
                        <div class="message-header">
                            <span class="message-author clickable-author" data-user-id="${message.author_id}">${escapeHtml(message.author_username || "Unknown User")}</span>
                            ${message.webhook_id || message.bot ? '<span class="bot-tag">BOT</span>' : ""}
                            <span class="message-timestamp">${formatTimestamp(message.created_at)}</span>
                        </div>
                        ` : ""}
                        ${inlineCard}
                        ${reactions}
                    </div>
                    <div class="message-actions">
                        <button class="icon-btn emoji-btn" title="Add Reaction"><i class="ph ph-smiley"></i></button>
                        <button class="icon-btn reply-btn" title="Reply"><i class="ph ph-arrow-bend-left-up"></i></button>
                    </div>
                </div>
            `;
        }

        return `
            <div class="message${compactClass}" data-message-id="${message.id}" data-author-id="${message.author_id}">
                ${!actuallyCompact ? `
                <div class="message-avatar clickable-avatar" style="background: ${avatarColor}" data-user-id="${message.author_id}">
                    <span class="avatar-initials">${initials}</span>
                    <span class="presence-dot ${presenceClass}"></span>
                </div>
                ` : hoverTimestampHtml}
                <div class="message-content">
                    ${replyRef}
                    ${!actuallyCompact ? `
                    <div class="message-header">
                        <span class="message-author clickable-author" data-user-id="${message.author_id}">${escapeHtml(message.author_username || "Unknown User")}</span>
                        ${message.webhook_id || message.bot ? '<span class="bot-tag">BOT</span>' : ""}
                        <span class="message-timestamp">${formatTimestamp(message.created_at)}</span>
                        ${(() => {
                        if (!isOwn || isSystem) return "";
                        if (AppState.messagingSettings?.read_receipts_enabled === false) return "";
                        const readCount = message.read_by?.length || message.read_count || 0;
                        const deliveryCount = message.delivery_count || 0;
                        const readerNames = (message.read_by || []).map(r => escapeHtml(r.username || r.id)).join(', ');
                        const readerInfo = readerNames ? ` title="Read by: ${readerNames}"` : '';
                        if (readCount > 0) return `<span class="status-icon read"${readerInfo}><i class="ph ph-checks"></i></span>`;
                        if (deliveryCount > 0) return '<span class="status-icon delivered"><i class="ph ph-checks"></i></span>';
                        return '<span class="status-icon sent"><i class="ph ph-check"></i></span>';
                    })()}</div>
                    ` : ""}
                    <div class="message-text">${this.renderMessageContent(message.content)}${edited}</div>
                    ${(() => {
                    if (!message.attachments || message.attachments.length === 0) return "";
                    const content = message.content || "";
                    const rendered = message.attachments
                        .filter(att => !content.includes(att.url))
                        .map(att => this.renderAttachment(att.filename, att.url, att.hash))
                        .join("");
                    return rendered ? `<div class="message-attachments">${rendered}</div>` : "";
                })()}
                    ${this.renderPoll(message)}
                    ${this.renderEmbeds(message.embeds, isOwn)}
                    ${reactions}
                    ${components}
                </div>
                <div class="message-actions">
                    <button class="icon-btn emoji-btn" title="Add Reaction"><i class="ph ph-smiley"></i></button>
                    <button class="icon-btn reply-btn" title="Reply"><i class="ph ph-arrow-bend-left-up"></i></button>
                    ${isOwn ? '<button class="icon-btn edit-btn" title="Edit"><i class="ph ph-pencil-simple"></i></button>' : ""}
                    ${isOwn ? '<button class="icon-btn delete-btn" title="Delete"><i class="ph ph-trash"></i></button>' : ""}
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
        const label = isAutoMod ? "Message removed by Automod" : "Message deleted by user";

        let auditLink = "";
        if (isAutoMod && this._canViewAutoModAudit()) {
            const violationId = message.metadata?.automod_violation_id;
            if (violationId) {
                auditLink = `<a href="#" class="automod-audit-link" data-violation-id="${escapeAttribute(String(violationId))}">View audit log</a>`;
            }
        }

        return `
            <div class="message message-tombstone${isAutoMod ? " message-tombstone-automod" : " message-tombstone-deleted"}" data-message-id="${message.id}" data-author-id="${message.author_id}">
                <div class="message-avatar clickable-avatar" style="background: ${avatarColor}" data-user-id="${message.author_id}">
                    <span class="avatar-initials">${initials}</span>
                    <span class="presence-dot offline"></span>
                </div>
                <div class="message-content">
                    <div class="message-header">
                        <span class="message-author clickable-author" data-user-id="${message.author_id}">${escapeHtml(authorName)}</span>
                        <span class="message-timestamp">${formatTimestamp(message.created_at)}</span>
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
            if (typeof hasPermission === 'function' && hasPermission(serverId, 'server.automod')) return true;
            if (typeof hasPermission === 'function' && hasPermission(serverId, 'administrator')) return true;
        } catch (e) { /* ignore */ }
        return false;
    },

    /**
     * Render attachments (images, video, audio, text, PDF, files).
     */
    renderAttachment(filename, url, hash = null) {
        const ext = filename.split(".").pop().toLowerCase();
        const imageExts = ["jpg", "jpeg", "png", "gif", "webp", "svg"];
        const videoExts = ["mp4", "webm", "mov", "avi"];
        const audioExts = ["mp3", "wav", "ogg", "flac", "m4a"];
        const pdfExts = ["pdf"];
        const resolvedUrl = this._normalizeMediaUrl(url);
        const downloadUrl = resolvedUrl + (resolvedUrl.includes("?") ? "&" : "?") + "download=1";
        const safeFilename = escapeHtml(filename);
        const attrUrl = sanitizeUrl(resolvedUrl) || '#';
        const attrDownloadUrl = sanitizeUrl(downloadUrl) || '#';
        const attrHash = hash ? escapeAttribute(hash) : '';
        const uniqueId = "media-" + Math.random().toString(36).substr(2, 9);

        if (imageExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'img'); }, 0);
            return `<div class="attachment attachment-image" data-attachment-url="${escapeAttribute(attrUrl)}" data-attachment-filename="${safeFilename}" data-attachment-hash="${attrHash}">
                <a href="${escapeAttribute(attrUrl)}" target="_blank" rel="noopener" class="attachment-preview-link"><img id="${uniqueId}" src="" alt="${safeFilename}" loading="lazy" class="attachment-preview loading"></a>
 <div class="attachment-footer"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download-btn"><i class="ph ph-download-simple"></i></a></div>
            </div>`;
        } else if (videoExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'video'); }, 0);
            return `<div class="attachment attachment-video"><video id="${uniqueId}" controls preload="metadata" class="attachment-preview loading"></video><div class="attachment-footer"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download-btn"><i class="ph ph-download-simple"></i></a></div></div>`;
        } else if (audioExts.includes(ext)) {
            setTimeout(() => { if (typeof this.loadSecureMedia === 'function') this.loadSecureMedia(uniqueId, resolvedUrl, 'audio'); }, 0);
            return `<div class="attachment attachment-audio"><div class="audio-preview-container"><audio id="${uniqueId}" controls preload="metadata" class="loading"></audio><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name">${safeFilename}</a></div></div>`;
        } else if (pdfExts.includes(ext)) {
            return `<div class="attachment attachment-pdf"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-name"><i class="ph ph-file-text"></i> ${safeFilename}</a></div>`;
        } else {
            return `<div class="attachment attachment-file"><a href="${escapeAttribute(attrDownloadUrl)}" download="${safeFilename}" class="attachment-download"><i class="ph ph-file-arrow-down"></i><span>${safeFilename}</span></a></div>`;
        }
    },

    _normalizeMediaUrl(url) {
        if (!url) return url;
        const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
        let resolvedUrl = url;
        if (apiBase && resolvedUrl.includes("tail79f345.ts.net")) {
            try { const parsed = new URL(resolvedUrl); resolvedUrl = `${apiBase}${parsed.pathname}${parsed.search}`; } catch { return url; }
        }
        if (apiBase && (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/"))) {
            resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
        }
        return resolvedUrl;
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
