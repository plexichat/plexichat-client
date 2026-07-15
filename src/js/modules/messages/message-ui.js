/**
 * Message UI Module
 * Handles HTML generation, DOM manipulation, and event listeners.
 */

window.MessageUI = window.MessageUI || (function () {
    return {
        _lastRenderTime: 0,
        RENDER_THROTTLE_MS: 500,

        renderMessages(channelId, handlers, force) {
            const now = Date.now();
            // Only throttle repeated re-renders of the SAME channel (e.g. rapid WS
            // events). A channel switch, or a forced post-fetch render, must always
            // paint so the instant cache render is never silently dropped.
            const sameChannel = String(channelId) === String(this._lastRenderedChannelId);
            if (!force && sameChannel && now - this._lastRenderTime < this.RENDER_THROTTLE_MS) return;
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

            if (startIndex > 0) {
                const placeholder = document.createElement("div");
                placeholder.className = "messages-load-more-placeholder";
                placeholder.innerHTML = `<button class="btn-load-more">Load older messages (${startIndex})</button>`;
                placeholder.querySelector('button').onclick = () => this.renderFullConversation(channelId, handlers);
                fragment.appendChild(placeholder);
            }

            messages.slice(startIndex).forEach((msg, i) => {
                const el = this.createMessageElement(msg, messages, startIndex + i, handlers);
                fragment.appendChild(el);
            });

            list.innerHTML = "";
            list.appendChild(fragment);
        },

        renderFullConversation(channelId, handlers) {
            const now = Date.now();
            if (now - this._lastRenderTime < this.RENDER_THROTTLE_MS) return;
            this._lastRenderTime = now;

            const list = document.getElementById("messages-list");
            const messages = AppState.messages[channelId] || [];
            if (!list || messages.length === 0) return;

            const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (localStorage.getItem('plexichat-compact-messages-enabled') !== 'false');
            const COMPACT_THRESHOLD = 5 * 60 * 1000;

            list.innerHTML = messages.map((msg, i) => {
                let shouldCompact = false;
                if (compactEnabled && i > 0) {
                    const prev = messages[i - 1];
                    const timeDiff = Math.abs(new Date(msg.created_at) - new Date(prev.created_at));
                    if (String(msg.author_id) === String(prev.author_id) && timeDiff < COMPACT_THRESHOLD && !msg.reply_to_id) {
                        shouldCompact = true;
                    }
                }
                return this.createMessageHTML(msg, shouldCompact);
            }).join("");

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
        updateMessageStatusInDOM(messageId, message) {
            const msgEl = document.querySelector(`[data-message-id="${messageId}"]`);
            if (!msgEl) return;

            const statusEl = msgEl.querySelector('.status-icon');
            if (!statusEl) return;

            const readCount = message.read_by?.length || message.read_count || 0;
            const deliveryCount = message.delivery_count || 0;

            let state, glyph;
            if (readCount > 0) {
                state = 'read';
                glyph = '<i class="ph ph-checks"></i>';
            } else if (deliveryCount > 0) {
                state = 'delivered';
                glyph = '<i class="ph ph-checks"></i>';
            } else {
                state = 'sent';
                glyph = '<i class="ph ph-check"></i>';
            }

            const readerNames = (message.read_by || []).map(r => (r.username || r.id)).join(', ');
            statusEl.className = `status-icon ${state}`;
            statusEl.title = readerNames ? `Read by: ${readerNames}` : '';
            statusEl.innerHTML = glyph;

            if (state === 'read') {
                statusEl.onclick = (e) => {
                    e.stopPropagation();
                    if (typeof window.showReadersList === 'function') window.showReadersList(message);
                };
            } else {
                statusEl.onclick = null;
            }
        },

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

        createMessageHTML(message, shouldCompact = false) {
            const isOwn = String(message.author_id) === String(AppState.currentUser?.id || AppState.currentUser?.user_id);
            const edited = message.edited_at ? '<span class="message-edited">(edited)</span>' : "";

            let replyRef = "";
            if (message.reply_to_id) {
                const channelId = message.channel_id || AppState.currentChannel?.id;
                const replyMsg = AppState.messages[channelId]?.find(m => String(m.id) === String(message.reply_to_id));
                if (replyMsg) {
                    replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                    <svg class="reply-icon" viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg>
                    <span class="reply-author">${escapeHtml(replyMsg.author_username || "Unknown")}</span>
                    <span class="reply-preview">${escapeHtml((replyMsg.content || "").substring(0, 50))}${replyMsg.content?.length > 50 ? "..." : ""}</span>
                </div>`;
                } else {
                    replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                    <svg class="reply-icon" viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg>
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
                    <div class="reaction${r.me ? " me" : ""}" data-emoji="${r.emoji}" title="${r.me ? "You reacted" : "Reaction"}: ${r.emoji}">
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
            const hoverTimestampHtml = `
            <div class="message-gutter-compact">
                <span class="message-hover-timestamp" title="${formatTimestamp(message.created_at)}">${formatTimestamp(message.created_at, true)}</span>
            </div>`;

            return `
            <div class="message${compactClass}" data-message-id="${message.id}" data-author-id="${message.author_id}">
                ${!actuallyCompact ? `
                <div class="message-avatar clickable-avatar" style="background: ${avatarColor}" data-user-id="${message.author_id}" title="View profile">
                    <span class="avatar-initials">${initials}</span>
                    <span class="presence-dot ${presenceClass}"></span>
                </div>
                ` : hoverTimestampHtml}
                <div class="message-content">
                    ${replyRef}
                    ${!actuallyCompact ? `
                    <div class="message-header">
                        <span class="message-author clickable-author" data-user-id="${message.author_id}" title="View profile">${escapeHtml(message.author_username || "Unknown User")}</span>
                        ${message.webhook_id || message.bot ? '<span class="bot-tag">BOT</span>' : ""}
                        <span class="message-timestamp">${formatTimestamp(message.created_at)}</span>
                        ${(() => {
                        if (!isOwn || isSystem) return "";
                        if (AppState.messagingSettings?.read_receipts_enabled === false) return "";

                        const readCount = message.read_by?.length || message.read_count || 0;
                        const deliveryCount = message.delivery_count || 0;

                        if (readCount > 0) {
                            return '<span class="status-icon read"><i class="ph ph-checks"></i></span>';
                        }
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

        _emojiLookupMap: null,
        _emojiLookupServerId: null,

        _getEmojiLookupMap() {
            const currentServerId = AppState.currentServer?.id;
            const emojiCount = window.EmojiPicker?.serverEmojis?.length || 0;
            if (this._emojiLookupServerId !== currentServerId || !this._emojiLookupMap || this._emojiLookupMap.size !== emojiCount) {
                this._emojiLookupMap = new Map();
                if (window.EmojiPicker?.serverEmojis) {
                    for (const emoji of EmojiPicker.serverEmojis) {
                        this._emojiLookupMap.set(String(emoji.id), emoji);
                    }
                }
                this._emojiLookupServerId = currentServerId;
            }
            return this._emojiLookupMap;
        },

        renderEmoji(emojiStr, url = null) {
            const customMatch = emojiStr.match(/^<(a)?:([a-zA-Z0-9_]+):(\d+)>$/);
            if (customMatch) {
                const animated = customMatch[1] === "a";
                const name = customMatch[2];
                const id = customMatch[3];

                let resolvedUrl = url;
                if (!resolvedUrl) {
                    const serverEmoji = this._getEmojiLookupMap().get(id);
                    if (serverEmoji && serverEmoji.url) {
                        resolvedUrl = serverEmoji.url;
                    }
                }

                if (resolvedUrl) {
                    resolvedUrl = this._normalizeMediaUrl(resolvedUrl);
                    return `<img class="custom-emoji${animated ? " animated" : ""}" src="${resolvedUrl}" alt=":${name}:" title=":${name}:">`;
                }
                return `:${name}:`;
            }
            return emojiStr;
        },

        _normalizeMediaUrl(url) {
            if (!url) return url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            let resolvedUrl = url;
            if (apiBase && resolvedUrl.includes("tail79f345.ts.net")) {
                try {
                    const parsed = new URL(resolvedUrl);
                    resolvedUrl = `${apiBase}${parsed.pathname}${parsed.search}`;
                } catch {
                    return url;
                }
            }
            if (apiBase && (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/"))) {
                resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
            }
            return resolvedUrl;
        },

        renderMessageContent(content) {
            if (!content) return "";
            let html = renderMarkdown(content);

            // Custom emoji replacement: <a:name:id> or <:name:id>
            // Use a more specific regex to avoid matching inside existing tags
            html = html.replace(/&lt;(a)?:([a-zA-Z0-9_]+):(\d+)&gt;/g, (match, animated, name, id) => {
                const serverEmoji = this._getEmojiLookupMap().get(id);
                if (serverEmoji && serverEmoji.url) {
                    return `<img class="custom-emoji inline${animated ? " animated" : ""}" src="${serverEmoji.url}" alt=":${name}:" title=":${name}:">`;
                }
                return `:${name}:`;
            });

            // Attachment and URL replacements
            html = html.replace(/\[Attachment: ([^\]]+)\]\(([^)]+)\)/g, (match, filename, url) => {
                let resolvedUrl = url;
                const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");

                if (url.includes('supabase.co') && url.includes('/s3/')) {
                    // Rewrite S3/Supabase URLs to our proxy
                    resolvedUrl = `${apiBase}/api/v1/media/attachments/${url.split('/').pop().split('?')[0]}`;
                }
                resolvedUrl = this._normalizeMediaUrl(resolvedUrl);

                return this.renderAttachment(filename, resolvedUrl);
            });
            html = html.replace(/(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+\.(jpg|jpeg|png|gif|webp))/gi, (match, url) => {
                const resolvedUrl = this._normalizeMediaUrl(url);
                const uniqueId = "inline-" + Math.random().toString(36).substr(2, 9);
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'img'), 0);
                return `<div class="attachment attachment-image inline-image"><a href="${resolvedUrl}" target="_blank" rel="noopener"><img id="${uniqueId}" src="" alt="Image" loading="lazy" class="attachment-preview loading"></a></div>`;
            });
            html = html.replace(/(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+)/gi, (match, url) => {
                // Check if it's an invite link
                if (url.includes('/invite/')) {
                    const inviteCode = url.split('/invite/').pop().split(/[?#]/)[0];
                    if (inviteCode && inviteCode.length >= 4) {
                        const placeholderId = `invite-embed-${Math.random().toString(36).substr(2, 9)}`;
                        // Call async renderer
                        setTimeout(() => this.autoRenderInviteEmbed(placeholderId, inviteCode), 0);
                        return `<div id="${placeholderId}" class="invite-embed-placeholder"><a href="${url}" target="_blank" rel="noopener" class="message-link">${url}</a></div>`;
                    }
                }
                const resolvedUrl = this._normalizeMediaUrl(url);
                return `<a href="${resolvedUrl}" target="_blank" rel="noopener" class="message-link">${resolvedUrl}</a>`;
            });
            if (typeof renderMentions === "function") html = renderMentions(html);
            return html;
        },

        async autoRenderInviteEmbed(elementId, inviteCode) {
            const container = document.getElementById(elementId);
            if (!container || !window.PlexiAPI) return;

            try {
                const invite = await window.PlexiAPI.getInvite(inviteCode);
                if (invite && !invite.error) {
                    // Construct a fake embed object from invite data
                    const embed = {
                        type: 'server_invite',
                        server_name: invite.server_name,
                        server_id: invite.server_id,
                        invite_code: inviteCode,
                        description: invite.server_description || '',
                        thumbnail: invite.server_icon_url ? { url: invite.server_icon_url } : null,
                        fields: [
                            { name: 'Members', value: String(invite.member_count || '?') }
                        ]
                    };

                    // Determine if this is our own message (greyed out logic)
                    const messageEl = container.closest('.message');
                    const authorId = messageEl?.dataset.authorId;
                    const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
                    const isOwn = String(authorId) === myId || messageEl?.classList.contains('own-message');

                    const html = this.renderServerInviteEmbed(embed, isOwn);
                    container.innerHTML = html;

                    // Setup click handlers for invite actions
                    const btn = container.querySelector('.join-server-btn');
                    if (btn) {
                        btn.addEventListener('click', async (e) => {
                            e.stopPropagation();
                            if (typeof window.joinServer === 'function') {
                                btn.disabled = true;
                                btn.textContent = 'Joining...';
                                if (await window.joinServer(inviteCode)) {
                                    btn.textContent = 'Joined!';
                                    btn.classList.add('success');
                                } else {
                                    btn.textContent = 'Join Server';
                                    btn.disabled = false;
                                }
                            }
                        });
                    }

                    const openServerBtn = container.querySelector('.open-server-btn');
                    if (openServerBtn) {
                        openServerBtn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const { serverId } = openServerBtn.dataset;
                            if (serverId && typeof window.selectServer === 'function') {
                                window.selectServer(serverId);
                            }
                        });
                    }
                }
            } catch (err) {
                console.warn('Failed to auto-render invite embed:', err);
            }
        },

        async loadSecureMedia(id, url, type, retryCount = 0) {
            const el = document.getElementById(id);
            if (!el) {
                // If the element isn't in the DOM yet, retry a few times (helps with async rendering/Join)
                if (retryCount < 10) {
                    setTimeout(() => this.loadSecureMedia(id, url, type, retryCount + 1), 100);
                }
                return;
            }
            if (!window.PlexiAPI) return;

            try {
                const result = await window.PlexiAPI.fetchMediaSecure(url);
                if (result.error) {
                    console.warn(`Failed to fetch secure media for ${id}:`, result.error);
                    if (type === 'img') {
                        if (el.parentElement) el.parentElement.innerHTML = '<div class="attachment-error">Failed to load image</div>';
                    } else if (type === 'audio' || type === 'video') {
                        if (el.parentElement) el.parentElement.innerHTML = '<div class="media-error">Failed to load media</div>';
                    }
                    return;
                }

                if (type === 'img') {
                    el.src = result.url;
                    el.classList.remove('loading');
                } else if (type === 'audio' || type === 'video') {
                    el.src = result.url;
                    if (typeof el.load === 'function') el.load();
                    el.classList.remove('loading');
                } else if (type === 'pdf') {
                    el.src = result.url;
                    el._blobUrl = result.url;
                } else if (type === 'text') {
                    const text = await result.blob.text();
                    const lines = text.split("\n");
                    let preview = lines.slice(0, 50).join("\n");
                    if (preview.length > 5000) preview = preview.substring(0, 5000) + "\n... (truncated)";
                    else if (lines.length > 50) preview += "\n... (" + (lines.length - 50) + " more lines)";
                    el.innerHTML = "<code>" + escapeHtml(preview) + "</code>";
                }
            } catch (err) {
                console.error(`Error loading secure media for ${id}:`, err);
            }
        },

        renderAttachment(filename, url, hash = null) {
            const ext = filename.split(".").pop().toLowerCase();
            const imageExts = ["jpg", "jpeg", "png", "gif", "webp", "svg"];
            const videoExts = ["mp4", "webm", "mov", "avi"];
            const audioExts = ["mp3", "wav", "ogg", "flac", "m4a"];
            const textExts = ["txt", "md", "json", "xml", "csv", "log", "ini", "cfg", "yaml", "yml", "html", "css", "js", "ts", "py", "java", "c", "cpp", "h", "hpp", "sh", "bat", "ps1", "sql", "rb", "go", "rs", "php"];
            const pdfExts = ["pdf"];
            const resolvedUrl = this._normalizeMediaUrl(url);

            const downloadUrl = resolvedUrl + (resolvedUrl.includes("?") ? "&" : "?") + "download=1";
            const attrUrl = resolvedUrl.replace(/"/g, '&quot;');
            const attrDownloadUrl = downloadUrl.replace(/"/g, '&quot;');
            const attrHash = hash ? hash.replace(/"/g, '&quot;') : '';
            const safeFilename = escapeHtml(filename);
            const uniqueId = "media-" + Math.random().toString(36).substr(2, 9);

            if (imageExts.includes(ext)) {
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'img'), 0);
                return `<div class="attachment attachment-image" data-attachment-url="${attrUrl}" data-attachment-filename="${safeFilename}" data-attachment-hash="${attrHash}">
                <a href="${attrUrl}" target="_blank" rel="noopener" class="attachment-preview-link"><img id="${uniqueId}" src="" alt="${safeFilename}" loading="lazy" class="attachment-preview loading" onerror="if(!this.src) return; this.parentElement.innerHTML='<div class=\\'attachment-error\\'>Failed to load image</div>'"></a>
                <div class="attachment-actions-overlay"><button class="attachment-report-btn" title="Report Image" data-url="${attrUrl}"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6h-5.6z"/></svg></button></div>
                <div class="attachment-footer"><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn" title="Download"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div>
            </div>`;
            } else if (videoExts.includes(ext)) {
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'video'), 0);
                return `<div class="attachment attachment-video" data-attachment-hash="${attrHash}"><video id="${uniqueId}" controls preload="metadata" class="attachment-preview loading"></video><div class="attachment-footer"><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div>`;
            } else if (audioExts.includes(ext)) {
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'audio'), 0);
                return `<div class="attachment attachment-audio" data-attachment-hash="${attrHash}"><div class="audio-preview-container"><div class="audio-icon"><svg viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg></div><div class="audio-info"><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><audio id="${uniqueId}" controls preload="metadata" class="loading"></audio></div><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div>`;
            } else if (textExts.includes(ext)) {
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'text'), 0);
                return `<div class="attachment attachment-text" data-attachment-hash="${attrHash}"><div class="text-preview-header"><svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><a href="${attrDownloadUrl}" download="${safeFilename}" class="text-download-btn"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div><pre class="text-preview-content" id="${uniqueId}"><code>Loading...</code></pre></div>`;
            } else if (pdfExts.includes(ext)) {
                setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'pdf'), 0);
                return `<div class="attachment attachment-pdf" title="Click to preview PDF" data-attachment-hash="${attrHash}"><div class="pdf-preview-card"><div id="${uniqueId}" class="pdf-icon clickable-pdf" data-url="${attrUrl}" data-filename="${safeFilename}"><svg viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z"/></svg></div><div class="pdf-info"><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name">${safeFilename}</a><a href="${attrDownloadUrl}" download="${safeFilename}" class="pdf-download"><svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg></a></div></div></div>`;
            } else {
                return `<div class="attachment attachment-file" data-attachment-hash="${attrHash}"><a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download"><svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zm-3-7v4h-2v-4H9l4-4 4 4h-4z"/></svg><span>${safeFilename}</span></a></div>`;
            }
        },

        renderStickerEmbed(embed) {
            const stickerUrl = this._normalizeMediaUrl(embed.url || '');
            const stickerName = embed.title || 'sticker';
            return `<div class="message-sticker" style="max-width: 160px; max-height: 160px; margin-top: 8px;"><img src="${stickerUrl}" alt="${escapeAttribute(stickerName)}" title="${escapeAttribute(stickerName)}" loading="lazy" style="max-width: 100%; max-height: 100%; object-fit: contain;"></div>`;
        },

        renderEmbeds(embeds, isOwn = false) {
            if (!embeds || !Array.isArray(embeds) || embeds.length === 0) return '';
            return embeds.map(embed => {
                if (embed.type === 'server_invite' && embed.invite_code) return this.renderServerInviteEmbed(embed, isOwn);
                if (embed.type === 'sticker' && embed.url) return this.renderStickerEmbed(embed);
                return this.renderGenericEmbed(embed);
            }).join('');
        },

        renderPoll(message) {
            const poll = message.poll;
            if (!poll) return '';
            const pollId = poll.id || poll.poll_id;
            const results = message.poll_results;
            const resultsOptions = Array.isArray(results?.options) ? results.options : [];
            const resultsMap = new Map(resultsOptions.map(opt => [String(opt.id), opt]));
            const userVotes = new Set((results?.user_votes || []).map(v => String(v)));
            const userVoted = results?.user_voted || userVotes.size > 0;
            const showResults = resultsOptions.length > 0 && resultsOptions.every(opt => opt.vote_count !== null) && !message._forceVoteMode;
            const totalVotes = (results?.total_votes ?? poll.total_votes ?? 0);
            const canVote = !poll.is_ended && (!userVoted || message._forceVoteMode);
            const typeText = poll.allow_multiple_choice ? "Multiple choice" : "Single choice";
            const statusText = poll.is_ended ? "Closed" : (poll.ends_at ? `Ends ${formatTimestamp(poll.ends_at, false, true)}` : "No end");
            const votesText = `${totalVotes} vote${totalVotes === 1 ? "" : "s"}`;
            const metaText = `${typeText} · ${statusText} · ${votesText}`;
            const optionsHtml = poll.options.map(opt => {
                const optId = String(opt.id);
                const optText = escapeHtml(opt.text || "");
                const isSelected = userVotes.has(optId);
                const badgeHtml = isSelected ? '<span class="poll-voted-badge"><i class="ph ph-check"></i> You voted</span>' : '';

                if (showResults) {
                    const count = resultsMap.get(optId)?.vote_count ?? 0;
                    const percent = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                    const selectedClass = isSelected ? " poll-option-selected" : "";

                    return `
                    <div class="poll-option-results${selectedClass}">
                        <div class="poll-option-header">
                            <span class="poll-option-text">${optText}${badgeHtml}</span>
                            <span class="poll-option-count">${count}</span>
                        </div>
                        <div class="poll-bar"><div class="poll-bar-fill" style="width: ${percent}%"></div></div>
                    </div>
                `;
                }

                if (poll.allow_multiple_choice) {
                    const checked = isSelected ? "checked" : "";
                    const disabled = canVote ? "" : "disabled";
                    const disabledClass = canVote ? "" : " disabled";
                    const selectedClass = isSelected ? " selected" : "";

                    return `
                    <label class="poll-option-choice${disabledClass}${selectedClass}">
                        <input type="checkbox" class="poll-option-checkbox" data-option-id="${optId}" ${checked} ${disabled}>
                        <span class="poll-option-text">${optText}${badgeHtml}</span>
                    </label>
                `;
                }

                const disabled = canVote ? "" : "disabled";
                const selectedClass = isSelected ? " selected" : "";
                return `<button class="poll-option-button${selectedClass}" data-option-id="${optId}" ${disabled}>${optText}${badgeHtml}</button>`;
            }).join('');

            const showResultsButton = !showResults && !message._forceVoteMode && (poll.results_visibility === "always" || poll.is_ended || userVoted);
            const changeVoteButton = !message._forceVoteMode && !poll.is_ended && userVoted;
            const voteButton = (poll.allow_multiple_choice || message._forceVoteMode) && canVote;

            const footerButtons = [
                showResultsButton ? `<button class="btn btn-secondary btn-sm poll-results-btn" data-poll-id="${pollId}">View results</button>` : '',
                changeVoteButton ? `<button class="btn btn-secondary btn-sm poll-change-vote-btn" data-poll-id="${pollId}">Change vote</button>` : '',
                voteButton ? `<button class="btn btn-primary btn-sm poll-vote-submit" data-poll-id="${pollId}" data-message-id="${message.id}">Vote</button>` : ''
            ].filter(Boolean).join('');
            const hiddenNote = !showResults && !showResultsButton ? `<div class="poll-results-hidden">Results hidden</div>` : '';
            return `
            <div class="message-poll" data-poll-id="${pollId}">
                <div class="poll-question">${escapeHtml(poll.question || "")}</div>
                <div class="poll-meta">${metaText}</div>
                <div class="poll-options">${optionsHtml}</div>
                <div class="poll-footer">${hiddenNote}${footerButtons}</div>
            </div>
        `;
        },

        renderServerInviteEmbed(embed, isOwn = false) {
            const serverName = escapeHtml(embed.server_name || embed.title || 'Server');
            const description = escapeHtml(embed.description || '');
            const inviteCode = escapeHtml(embed.invite_code);
            const memberCount = embed.fields?.find(f => f.name === 'Members')?.value || '?';
            const thumbnailUrl = this._normalizeMediaUrl(embed.thumbnail?.url || '');
            const serverId = embed.server_id || '';
            const color = embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865f2';
            const serverInitials = serverName.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
            const fallbackColor = typeof getAvatarColor === 'function' ? getAvatarColor(serverId) : '#5865f2';
            const isJoined = serverId && window.AppState?.servers?.some(s => String(s.id) === String(serverId));
            const thumbnailHtml = thumbnailUrl
                ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt="Server icon" class="server-invite-icon" data-fallback-initials="${serverInitials}" data-fallback-color="${fallbackColor}"></div>`
                : `<div class="embed-thumbnail embed-thumbnail-fallback" style="background: ${fallbackColor}"><span>${serverInitials}</span></div>`;
            let actionButton;
            if (isOwn) actionButton = `<button class="btn btn-secondary btn-sm" disabled>You sent this</button>`;
            else if (isJoined) actionButton = `<button class="btn btn-success btn-sm open-server-btn" type="button" data-server-id="${escapeAttribute(serverId)}">Already Joined</button>`;
            else actionButton = `<button class="btn btn-primary btn-sm join-server-btn" type="button" data-invite-code="${escapeAttribute(inviteCode)}">Join Server</button>`;
            return `<div class="message-embed server-invite-embed${isOwn ? ' greyed-out' : ''}" style="border-left-color: ${color}"><div class="embed-content">${thumbnailHtml}<div class="embed-body"><div class="embed-header"><span class="embed-title">${serverName}</span></div>${description ? `<div class="embed-description">${description}</div>` : ''}<div class="embed-fields"><div class="embed-field inline"><span class="field-name">Members</span><span class="field-value">${memberCount}</span></div></div><div class="embed-actions">${actionButton}</div></div></div></div>`;
        },

        renderGenericEmbed(embed) {
            const title = embed.title ? escapeHtml(embed.title) : '';
            const description = embed.description ? escapeHtml(embed.description) : '';
            const color = embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865f2';
            const thumbnailUrl = this._normalizeMediaUrl(embed.thumbnail?.url || '');
            const imageUrl = this._normalizeMediaUrl(embed.image?.url || '');
            const footerText = embed.footer?.text ? escapeHtml(embed.footer.text) : '';
            let fieldsHtml = '';
            if (embed.fields && Array.isArray(embed.fields)) {
                fieldsHtml = `<div class="embed-fields">${embed.fields.map(field => `<div class="embed-field ${field.inline ? 'inline' : ''}"><span class="field-name">${escapeHtml(field.name || '')}</span><span class="field-value">${escapeHtml(field.value || '')}</span></div>`).join('')}</div>`;
            }
            return `<div class="message-embed" style="border-left-color: ${color}"><div class="embed-content">${thumbnailUrl ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt=""></div>` : ''}<div class="embed-body">${title ? `<div class="embed-header"><span class="embed-title">${title}</span></div>` : ''}${description ? `<div class="embed-description">${description}</div>` : ''}${fieldsHtml}${imageUrl ? `<div class="embed-image"><img src="${imageUrl}" alt=""></div>` : ''}${footerText ? `<div class="embed-footer">${footerText}</div>` : ''}</div></div></div>`;
        },

        showMessageContextMenu(e, message) {
            e.preventDefault();
            const isOwn = String(message.author_id) === String(AppState.currentUser?.id);
            const isPinned = message.pinned;
            const items = [
                { label: "Reply", action: "reply", handler: () => window.setReplyTo(message) },
                { label: "Add Reaction", action: "react", handler: () => { const serverId = AppState.currentServer?.id; window.EmojiPicker?.show(e.clientX, e.clientY, (emoji) => window.addReaction(message.id, emoji), serverId); } },
                { label: "Copy Text", action: "copy", handler: () => { navigator.clipboard.writeText(message.content || ""); showToast("Copied to clipboard", "success"); } },
                { label: "Copy Message ID", action: "copy-id", handler: () => { navigator.clipboard.writeText(message.id); showToast("Message ID copied", "success"); } },
                { separator: true },
                { label: isPinned ? "Unpin Message" : "Pin Message", action: "pin", handler: () => isPinned ? window.unpinMessage(message.id) : window.pinMessage(message.id) },
            ];
            if (!isOwn) {
                items.push({ separator: true });
                items.push({ label: "Report Message", action: "report-message", danger: true, handler: () => this.showReportMessageModal(message) });
                if (message.attachments && message.attachments.length > 0) items.push({ label: "Report Attachment", action: "report-attachment", danger: true, handler: () => this.showReportContentModal(message) });
            }
            if (isOwn) {
                items.push({ separator: true });
                items.push({ label: "Edit", action: "edit", handler: () => window.startEditMessage(message) });
                items.push({ label: "Delete", action: "delete", danger: true, handler: () => window.deleteMessage(message.id) });
            }
            window.ContextMenu?.show(e.clientX, e.clientY, items);
        },

        async showPinnedMessages() {
            if (!AppState.currentChannel) { showToast("Select a channel first", "error"); return; }
            const result = await window.PlexiAPI?.getPinnedMessages(AppState.currentChannel.id);
            if (result?.error) { showToast("Failed to load pinned messages: " + result.error.message, "error"); return; }
            this.showPinnedMessagesModal(Array.isArray(result) ? result : []);
        },

        showPinnedMessagesModal(messages) {
            let modal = document.getElementById("pinned-messages-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "pinned-messages-modal";
                modal.className = "modal hidden";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Pinned Messages</h2><button class="close-btn" data-close>&times;</button></div><div class="pinned-messages-list" id="pinned-messages-list"></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
            }
            const list = modal.querySelector("#pinned-messages-list");
            if (messages.length === 0) list.innerHTML = '<div class="empty-state"><p>No pinned messages in this channel.</p></div>';
            else {
                list.innerHTML = messages.map(msg => `<div class="pinned-message" data-message-id="${msg.id}"><div class="pinned-message-header"><span class="pinned-author">${escapeHtml(msg.author_username || "Unknown")}</span><span class="pinned-time">${formatTimestamp(msg.created_at)}</span></div><div class="pinned-content">${escapeHtml(msg.content || "")}</div><div class="pinned-actions"><button class="btn btn-small btn-secondary jump-btn">Jump to Message</button><button class="btn btn-small btn-secondary unpin-btn">Unpin</button></div></div>`).join("");
                list.querySelectorAll(".pinned-message").forEach(el => {
                    const id = el.dataset.messageId;
                    el.querySelector(".jump-btn").addEventListener("click", () => { modal.classList.add("hidden"); window.scrollToMessage(id); });
                    el.querySelector(".unpin-btn").addEventListener("click", async () => { await window.unpinMessage(id); el.remove(); if (list.querySelectorAll(".pinned-message").length === 0) list.innerHTML = '<div class="empty-state"><p>No pinned messages in this channel.</p></div>'; });
                });
            }
            modal.classList.remove("hidden");
        },

        showSearchModal() {
            let modal = document.getElementById("search-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "search-modal";
                modal.className = "modal hidden";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Search Messages</h2><button class="close-btn" data-close>&times;</button></div><div class="search-container"><div class="form-group"><input type="text" id="search-input" placeholder="Search messages..." autocomplete="off"></div><div class="search-results" id="search-results"></div></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                let searchTimeout = null;
                const input = modal.querySelector("#search-input");
                const updateResults = async () => { const query = input.value; const results = await window.searchMessages(query); this.renderSearchResults(results); };
                input.addEventListener("input", () => { clearTimeout(searchTimeout); searchTimeout = setTimeout(updateResults, 300); });
                input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(searchTimeout); updateResults(); } });
            }
            modal.querySelector("#search-input").value = "";
            modal.querySelector("#search-results").innerHTML = '<div class="empty-state"><p>Type to search messages...</p></div>';
            modal.classList.remove("hidden");
            modal.querySelector("#search-input").focus();
        },

        renderSearchResults(messages) {
            const container = document.getElementById("search-results");
            if (!container) return;
            if (messages.length === 0) { container.innerHTML = '<div class="empty-state"><p>No messages found.</p></div>'; return; }
            container.innerHTML = messages.map(msg => `<div class="search-result" data-message-id="${msg.id}"><div class="search-result-header"><span class="search-author">${escapeHtml(msg.author_username || "Unknown")}</span><span class="search-time">${formatTimestamp(msg.created_at)}</span></div><div class="search-content">${escapeHtml(msg.content || "")}</div></div>`).join("");
            container.querySelectorAll(".search-result").forEach(el => el.addEventListener("click", () => { document.getElementById("search-modal").classList.add("hidden"); window.scrollToMessage(el.dataset.messageId); }));
        },

        updateTypingIndicator() {
            let indicator = document.querySelector(".typing-indicator");
            const channelId = AppState.currentChannel?.id;
            const typingUsers = channelId ? Object.values(AppState.typingUsers[channelId] || {}) : [];
            if (typingUsers.length === 0) { indicator?.remove(); return; }
            if (!indicator) {
                indicator = document.createElement("div");
                indicator.className = "typing-indicator";
                const inputContainer = document.getElementById("message-input-container");
                inputContainer?.parentNode?.insertBefore(indicator, inputContainer);
            }
            const names = typingUsers.map(u => u.username);
            const text = names.length === 1 ? `${names[0]} is typing` : names.length === 2 ? `${names[0]} and ${names[1]} are typing` : `${names.length} people are typing`;
            indicator.innerHTML = `<div class="typing-dots"><span></span><span></span><span></span></div><span>${escapeHtml(text)}</span>`;
        },

        async fetchTextPreview(elementId, url) {
            const element = document.getElementById(elementId);
            if (!element) return;
            try {
                const response = await fetch(url, { headers: { Authorization: window.PlexiAPI?.token ? `Bearer ${PlexiAPI.token}` : "" } });
                if (!response.ok) { element.innerHTML = '<code class="text-preview-error">Failed to load preview</code>'; return; }
                const text = await response.text();
                const lines = text.split("\n");
                let preview = lines.slice(0, 50).join("\n");
                if (preview.length > 5000) preview = preview.substring(0, 5000) + "\n... (truncated)";
                else if (lines.length > 50) preview += "\n... (" + (lines.length - 50) + " more lines)";
                element.innerHTML = "<code>" + escapeHtml(preview) + "</code>";
            } catch { element.innerHTML = '<code class="text-preview-error">Failed to load preview</code>'; }
        },

        openPdfPreview(url, filename) {
            let modal = document.getElementById("pdf-preview-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "pdf-preview-modal";
                modal.className = "modal";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-large"><div class="modal-header"><h2 id="pdf-preview-title">PDF Preview</h2><button class="close-btn" data-close>&times;</button></div><div class="pdf-preview-body"><iframe id="pdf-preview-iframe" src="about:blank" title="PDF Preview" frameborder="0"></iframe></div><div class="modal-actions"><a id="pdf-download-btn" href="" download="" class="btn btn-primary"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>Download</a><button class="btn btn-secondary" data-close>Close</button></div></div>`;
                document.body.appendChild(modal);
                const closeModal = () => { modal.classList.add("hidden"); const iframe = document.getElementById("pdf-preview-iframe"); if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl); iframe._oldUrl = null; iframe.src = "about:blank"; };
                modal.querySelector(".modal-overlay").addEventListener("click", closeModal);
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", closeModal));
            }
            document.getElementById("pdf-preview-title").textContent = filename || "PDF Preview";
            const iframe = document.getElementById("pdf-preview-iframe");
            iframe.src = "about:blank";
            let resolvedUrl = url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            if (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/")) {
                resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
            }

            window.PlexiAPI.fetchMediaSecure(resolvedUrl)
                .then(result => {
                    if (result.error) throw new Error(result.error.message);
                    const blobUrl = result.url;
                    iframe.src = blobUrl;
                    const btn = document.getElementById("pdf-download-btn");
                    btn.href = blobUrl;
                    btn.download = filename || "document.pdf";
                    if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
                    iframe._oldUrl = blobUrl;
                })
                .catch(err => { const dl = resolvedUrl + (resolvedUrl.includes('?') ? '&' : '?') + 'download=1'; iframe.srcdoc = `<div style="color: #eaeaea; background: #1a1a2e; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; font-family: sans-serif; text-align: center; padding: 20px;"><svg viewBox="0 0 24 24" fill="#e94560" width="48" height="48" style="margin-bottom: 15px;"><path d="M13 14h-2V9h2v5zm0 4h-2v-2h2v2zm-12 3h22L12 2 1 21z"/></svg><div style="font-size: 18px; font-weight: bold; margin-bottom: 10px;">Unable to preview PDF</div><div style="font-size: 14px; opacity: 0.8; margin-bottom: 20px;">${err.message || 'The PDF could not be loaded for preview.'}</div><a href="${dl}" target="_blank" style="background: #e94560; color: white; text-decoration: none; padding: 10px 20px; border-radius: 4px; font-weight: bold;">Download File Instead</a></div>`; const btn = document.getElementById("pdf-download-btn"); btn.href = dl; });
            modal.classList.remove("hidden");
        },

        showReportMessageModal(message) {
            let modal = document.getElementById("report-message-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "report-message-modal";
                modal.className = "modal";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Report Message</h2><button class="close-btn" data-close>&times;</button></div><div class="modal-body"><p style="color: var(--text-muted); margin-bottom: 16px;">Report this message for violating community guidelines. Reports are reviewed by moderators.</p><div class="report-message-preview" style="margin-bottom: 16px; padding: 12px; background: var(--bg-tertiary); border-radius: 8px; border-left: 3px solid var(--accent);"><div class="report-preview-author" style="font-weight: 600; margin-bottom: 4px;"></div><div class="report-preview-content" style="color: var(--text-secondary); font-size: 14px; word-break: break-word;"></div></div><div class="form-group"><label for="report-msg-category">Category</label><select id="report-msg-category" class="form-input"><option value="harassment">Harassment</option><option value="hate_speech">Hate Speech</option><option value="threats">Threats</option><option value="spam">Spam</option><option value="inappropriate">Inappropriate Content</option><option value="illegal">Illegal Content</option><option value="impersonation">Impersonation</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-msg-reason">Reason</label><input type="text" id="report-msg-reason" class="form-input" placeholder="Brief reason for report" maxlength="500"></div><div class="form-group"><label for="report-msg-details">Additional Details (optional)</label><textarea id="report-msg-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-msg-report-btn">Submit Report</button></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
            }
            modal.querySelector(".report-preview-author").textContent = message.author_username || `User ${String(message.author_id).slice(-4)}`;
            modal.querySelector(".report-preview-content").textContent = message.content ? (message.content.length > 200 ? message.content.slice(0, 200) + "..." : message.content) : "(No text content)";
            modal.dataset.messageId = message.id;
            modal.dataset.channelId = AppState.currentChannel?.id || "";
            modal.dataset.serverId = AppState.currentServer?.id || "";
            modal.dataset.authorId = message.author_id;
            document.getElementById("report-msg-category").value = "harassment";
            document.getElementById("report-msg-reason").value = "";
            document.getElementById("report-msg-details").value = "";
            document.getElementById("submit-msg-report-btn").onclick = () => this.submitMessageReport(modal);
            modal.classList.remove("hidden");
        },

        async submitMessageReport(modal) {
            const mid = modal.dataset.messageId, cid = modal.dataset.channelId, sid = modal.dataset.serverId || null;
            const cat = document.getElementById("report-msg-category").value, reason = document.getElementById("report-msg-reason").value.trim(), det = document.getElementById("report-msg-details").value.trim();
            if (!reason) { showToast("Please provide a reason for the report", "error"); return; }
            const btn = document.getElementById("submit-msg-report-btn"); btn.disabled = true; btn.textContent = "Submitting...";
            try {
                const r = await window.PlexiAPI?.reportMessage(mid, cid, reason, cat, det || null, sid);
                if (r?.error) showToast("Failed to submit report: " + r.error.message, "error");
                else { showToast("Report submitted successfully.", "success"); modal.classList.add("hidden"); }
            } catch { showToast("Failed to submit report", "error"); } finally { btn.disabled = false; btn.textContent = "Submit Report"; }
        },

        showReportContentModal(message, preselectedAttachmentIndex = null) {
            let modal = document.getElementById("report-content-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "report-content-modal";
                modal.className = "modal";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Report Content</h2><button class="close-btn" data-close>&times;</button></div><div class="modal-body"><p style="color: var(--text-muted); margin-bottom: 16px;">Report this content for violating community guidelines. Reports are reviewed by moderators.</p><div id="report-image-preview" style="margin-bottom: 16px; display: none;"><img id="report-preview-img" style="max-width: 200px; max-height: 150px; border-radius: 8px; border: 1px solid var(--border-color);"></div><div class="form-group"><label for="report-attachment">Attachment</label><select id="report-attachment" class="form-input"></select></div><div class="form-group"><label for="report-reason">Reason</label><select id="report-reason" class="form-input"><option value="inappropriate">Inappropriate Content</option><option value="harassment">Harassment</option><option value="spam">Spam</option><option value="illegal">Illegal Content</option><option value="malware">Malware/Virus</option><option value="csam">Child Safety Concern</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-details">Additional Details (optional)</label><textarea id="report-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea></div><div class="form-group" style="margin-top: 16px; padding: 12px; background: var(--bg-secondary); border-radius: 8px;"><label style="display: flex; align-items: center; gap: 8px; cursor: pointer;"><input type="checkbox" id="report-block-uploader" style="width: 18px; height: 18px;"><span>Request to block uploader from future uploads</span></label><p style="color: var(--text-muted); font-size: 12px; margin-top: 4px; margin-left: 26px;">Moderators will review this request. Use for repeat offenders.</p></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-report-btn">Submit Report</button></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                document.getElementById("report-attachment").addEventListener("change", () => this.updateReportPreview(modal));
            }
            const sel = document.getElementById("report-attachment");
            sel.innerHTML = "";
            (message.attachments || []).forEach((att, i) => {
                const opt = document.createElement("option");
                opt.value = String(i);
                opt.dataset.hash = String(att.hash || att.checksum || "");
                opt.dataset.url = String(att.url || "");
                opt.textContent = att.filename || `Attachment ${i + 1}`;
                sel.appendChild(opt);
            });
            if (preselectedAttachmentIndex !== null) sel.value = preselectedAttachmentIndex;
            modal.dataset.messageId = message.id; modal.dataset.authorId = message.author_id; modal.dataset.attachments = JSON.stringify(message.attachments);
            document.getElementById("report-reason").value = "inappropriate"; document.getElementById("report-details").value = ""; document.getElementById("report-block-uploader").checked = false;
            this.updateReportPreview(modal);
            document.getElementById("submit-report-btn").onclick = () => this.submitContentReport(modal, message);
            modal.classList.remove("hidden");
        },

        updateReportPreview() {
            const sel = document.getElementById("report-attachment"), pre = document.getElementById("report-image-preview"), img = document.getElementById("report-preview-img");
            const url = sel.options[sel.selectedIndex]?.dataset?.url;
            if (url && this.isImageUrl(url)) { img.src = url; pre.style.display = "block"; } else pre.style.display = "none";
        },

        isImageUrl(url) {
            if (!url) return false;
            return ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].some(ext => url.toLowerCase().includes(ext));
        },

        showReportImageModal(message, attachmentIndex) { this.showReportContentModal(message, attachmentIndex); },

        async submitContentReport(modal, message) {
            const idx = parseInt(document.getElementById("report-attachment").value), reason = document.getElementById("report-reason").value, det = document.getElementById("report-details").value.trim(), block = document.getElementById("report-block-uploader").checked;
            const atts = JSON.parse(modal.dataset.attachments), att = atts[idx];
            if (!att) { showToast("Please select an attachment to report", "error"); return; }
            const hash = att.hash || att.checksum || "URL_REPORT", btn = document.getElementById("submit-report-btn");
            btn.disabled = true; btn.textContent = "Submitting...";
            try {
                const r = await window.PlexiAPI?.reportContentHash(hash, reason, det || null, { uploaderId: message.author_id, messageId: message.id, attachmentUrl: att.url, blockUploader: block });
                if (r?.error) showToast("Failed to submit report: " + r.error.message, "error");
                else { showToast("Report submitted successfully.", "success"); modal.classList.add("hidden"); }
            } catch { showToast("Failed to submit report", "error"); } finally { btn.disabled = false; btn.textContent = "Submit Report"; }
        },

        showReadersList(message) {
            if (!message || !message.read_by || message.read_by.length === 0) return;
            let modal = document.getElementById('readers-modal');
            if (!modal) {
                modal = document.createElement('div'); modal.id = 'readers-modal'; modal.className = 'modal readers-modal';
                modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header">
                        <h2>Message Read By</h2>
                        <button class="close-btn" data-close>&times;</button>
                    </div>
                    <div class="readers-list" id="readers-list-content"></div>
                </div>`;
                document.body.appendChild(modal);
                modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
                modal.querySelector('[data-close]').addEventListener('click', () => modal.classList.add('hidden'));
            }

            modal.dataset.messageId = message.id;
            this.renderReadersList(message.read_by);
            modal.classList.remove('hidden');
        },

        renderReadersList(readers) {
            const listContent = document.getElementById('readers-list-content');
            if (!listContent) return;

            listContent.innerHTML = `
            <div class="reader-section-header">Readers (${readers.length})</div>
            ${readers.map(u => {
                const uid = u.id || u.user_id;
                const avatarColor = getAvatarColor(uid);
                const initials = u.username.charAt(0).toUpperCase();
                const avatarHtml = u.avatar_url ?
                    `<img src="${u.avatar_url}" alt="${escapeHtml(u.username)}">` :
                    `<span class="avatar-initials">${initials}</span>`;

                return `
                    <div class="reader-item" data-user-id="${uid}">
                        <div class="reader-avatar" style="background: ${avatarColor}">
                            ${avatarHtml}
                        </div>
                        <span class="reader-name">${escapeHtml(u.username)}</span>
                    </div>`;
            }).join('')}
        `;

            // Add click handlers for profiles
            listContent.querySelectorAll('.reader-item').forEach(item => {
                item.addEventListener('click', () => {
                    const userId = item.dataset.userId;
                    const reader = readers.find(r => String(r.id || r.user_id) === userId);
                    if (reader && typeof window.showMemberProfile === 'function') {
                        window.showMemberProfile({
                            user_id: userId,
                            id: userId,
                            username: reader.username,
                            avatar_url: reader.avatar_url
                        });
                    }
                });
            });
        },

        updateReadersList(message) {
            const modal = document.getElementById('readers-modal');
            if (!modal || modal.classList.contains('hidden')) return;

            if (String(modal.dataset.messageId) === String(message.id)) {
                if (message.read_by) {
                    this.renderReadersList(message.read_by);
                }
            }
        }
    };
})();
