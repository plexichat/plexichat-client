/**
 * Message Parser Module
 * Markdown, embed formatting, emoji resolution, and secure media loading.
 * Extracted from message-ui.js
 */

const MessageParser = {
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
                if (serverEmoji && serverEmoji.url) resolvedUrl = serverEmoji.url;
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
            try { const parsed = new URL(resolvedUrl); resolvedUrl = `${apiBase}${parsed.pathname}${parsed.search}`; } catch (err) { return url; }
        }
        if (apiBase && (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/"))) {
            resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
        }
        return resolvedUrl;
    },

    renderMessageContent(content) {
        if (!content) return "";
        let html = typeof renderMarkdown === 'function' ? renderMarkdown(content) : escapeHtml(content);

        // Custom emoji replacement
        html = html.replace(/&lt;(a)?:([a-zA-Z0-9_]+):(\d+)&gt;/g, (match, animated, name, id) => {
            const serverEmoji = this._getEmojiLookupMap().get(id);
            if (serverEmoji && serverEmoji.url) {
                return `<img class="custom-emoji inline${animated ? " animated" : ""}" src="${serverEmoji.url}" alt=":${name}:" title=":${name}:">`;
            }
            return `:${name}:`;
        });

        // Attachment replacements
        html = html.replace(/\[Attachment: ([^\]]+)\]\(([^)]+)\)/g, (match, filename, url) => {
            let resolvedUrl = url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            if (url.includes('supabase.co') && url.includes('/s3/')) {
                resolvedUrl = `${apiBase}/api/v1/media/attachments/${url.split('/').pop().split('?')[0]}`;
            }
            resolvedUrl = this._normalizeMediaUrl(resolvedUrl);
            if (typeof MessageRenderer !== 'undefined' && MessageRenderer.renderAttachment) {
                return MessageRenderer.renderAttachment(filename, resolvedUrl);
            }
            return `<a href="${resolvedUrl}">${escapeHtml(filename)}</a>`;
        });

        // Inline image URLs
        html = html.replace(/(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+\.(jpg|jpeg|png|gif|webp))/gi, (match, url) => {
            const resolvedUrl = this._normalizeMediaUrl(url);
            const uniqueId = "inline-" + Math.random().toString(36).substr(2, 9);
            setTimeout(() => this.loadSecureMedia(uniqueId, resolvedUrl, 'img'), 0);
            return `<div class="attachment attachment-image inline-image"><a href="${resolvedUrl}" target="_blank" rel="noopener"><img id="${uniqueId}" src="" alt="Image" loading="lazy" class="attachment-preview loading"></a></div>`;
        });

        // General URLs
        html = html.replace(/(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+)/gi, (match, url) => {
            if (url.includes('/invite/')) {
                const inviteCode = url.split('/invite/').pop().split(/[?#]/)[0];
                if (inviteCode && inviteCode.length >= 4) {
                    const placeholderId = `invite-embed-${Math.random().toString(36).substr(2, 9)}`;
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
                const embed = {
                    type: 'server_invite',
                    server_name: invite.server_name,
                    server_id: invite.server_id,
                    invite_code: inviteCode,
                    description: invite.server_description || '',
                    thumbnail: invite.server_icon_url ? { url: invite.server_icon_url } : null,
                    fields: [{ name: 'Members', value: String(invite.member_count || '?') }]
                };

                const html = typeof MessageRenderer !== 'undefined' && MessageRenderer.renderServerInviteEmbed
                    ? MessageRenderer.renderServerInviteEmbed(embed)
                    : '';
                container.innerHTML = html;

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
            }
        } catch (err) {
            console.warn('Failed to auto-render invite embed:', err);
        }
    },

    async loadSecureMedia(id, url, type, retryCount = 0) {
        const el = document.getElementById(id);
        if (!el) {
            if (retryCount < 10) {
                setTimeout(() => this.loadSecureMedia(id, url, type, retryCount + 1), 100);
            }
            return;
        }
        if (!window.PlexiAPI) return;

        try {
            const result = await window.PlexiAPI.fetchMediaSecure(url);
            if (result.error) {
                if (type === 'img') { if (el.parentElement) el.parentElement.innerHTML = '<div class="attachment-error">Failed to load image</div>'; }
                return;
            }
            if (type === 'img') { el.src = result.url; el.classList.remove('loading'); }
            else if (type === 'audio' || type === 'video') { el.src = result.url; if (typeof el.load === 'function') el.load(); el.classList.remove('loading'); }
            else if (type === 'text') {
                const text = await result.blob.text();
                const lines = text.split("\n");
                let preview = lines.slice(0, 50).join("\n");
                if (preview.length > 5000) preview = preview.substring(0, 5000) + "\n...";
                else if (lines.length > 50) preview += "\n... (" + (lines.length - 50) + " more lines)";
                el.innerHTML = "<code>" + escapeHtml(preview) + "</code>";
            }
        } catch (err) {
            console.error(`Error loading secure media for ${id}:`, err);
        }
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
        const statusText = poll.is_ended ? "Closed" : (poll.ends_at ? `Ends ${formatTimestamp(poll.ends_at)}` : "No end");
        const votesText = `${totalVotes} vote${totalVotes === 1 ? "" : "s"}`;
        const metaText = `${typeText} · ${statusText} · ${votesText}`;

        const optionsHtml = poll.options.map(opt => {
            const optId = String(opt.id);
            const optText = escapeHtml(opt.text || "");
            const isSelected = userVotes.has(optId);
            const badgeHtml = isSelected ? '<span class="poll-voted-badge">✓ You voted</span>' : '';
            if (showResults) {
                const count = resultsMap.get(optId)?.vote_count ?? 0;
                const percent = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                return `<div class="poll-option-results${isSelected ? ' poll-option-selected' : ''}"><div class="poll-option-header"><span class="poll-option-text">${optText}${badgeHtml}</span><span class="poll-option-count">${count}</span></div><div class="poll-bar"><div class="poll-bar-fill" style="width:${percent}%"></div></div></div>`;
            }
            if (poll.allow_multiple_choice) {
                return `<label class="poll-option-choice${canVote ? '' : ' disabled'}${isSelected ? ' selected' : ''}"><input type="checkbox" class="poll-option-checkbox" data-option-id="${optId}" ${isSelected ? 'checked' : ''} ${canVote ? '' : 'disabled'}><span class="poll-option-text">${optText}${badgeHtml}</span></label>`;
            }
            return `<button class="poll-option-button${isSelected ? ' selected' : ''}" data-option-id="${optId}" ${canVote ? '' : 'disabled'}>${optText}${badgeHtml}</button>`;
        }).join('');

        return `<div class="message-poll" data-poll-id="${pollId}"><div class="poll-question">${escapeHtml(poll.question || "")}</div><div class="poll-meta">${metaText}</div><div class="poll-options">${optionsHtml}</div></div>`;
    },

    renderEmbeds(embeds, isOwn = false) {
        if (!embeds || !Array.isArray(embeds) || embeds.length === 0) return '';
        return embeds.map(embed => {
            if (embed.type === 'server_invite' && embed.invite_code) return this.renderServerInviteEmbed(embed, isOwn);
            if (embed.type === 'sticker' && embed.url) return this.renderStickerEmbed(embed);
            return this.renderGenericEmbed(embed);
        }).join('');
    },

    renderStickerEmbed(embed) {
        const stickerUrl = this._normalizeMediaUrl(embed.url || '');
        const stickerName = embed.title || 'sticker';
        return `<div class="message-sticker" style="max-width:160px;max-height:160px;margin-top:8px;"><img src="${stickerUrl}" alt="${escapeHtml(stickerName)}" loading="lazy" style="max-width:100%;max-height:100%;object-fit:contain;"></div>`;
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
            ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt="Server icon" class="server-invite-icon"></div>`
            : `<div class="embed-thumbnail embed-thumbnail-fallback" style="background:${fallbackColor}"><span>${serverInitials}</span></div>`;
        let actionButton;
        if (isOwn) actionButton = `<button class="btn btn-secondary btn-sm" disabled>You sent this</button>`;
        else if (isJoined) actionButton = `<button class="btn btn-success btn-sm open-server-btn" type="button" data-server-id="${serverId}">Already Joined</button>`;
        else actionButton = `<button class="btn btn-primary btn-sm join-server-btn" type="button" data-invite-code="${inviteCode}">Join Server</button>`;
        return `<div class="message-embed server-invite-embed${isOwn ? ' greyed-out' : ''}" style="border-left-color:${color}"><div class="embed-content">${thumbnailHtml}<div class="embed-body"><div class="embed-header"><span class="embed-title">${serverName}</span></div>${description ? `<div class="embed-description">${description}</div>` : ''}<div class="embed-fields"><div class="embed-field inline"><span class="field-name">Members</span><span class="field-value">${memberCount}</span></div></div><div class="embed-actions">${actionButton}</div></div></div></div>`;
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
        return `<div class="message-embed" style="border-left-color:${color}"><div class="embed-content">${thumbnailUrl ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt=""></div>` : ''}<div class="embed-body">${title ? `<div class="embed-header"><span class="embed-title">${title}</span></div>` : ''}${description ? `<div class="embed-description">${description}</div>` : ''}${fieldsHtml}${imageUrl ? `<div class="embed-image"><img src="${imageUrl}" alt=""></div>` : ''}${footerText ? `<div class="embed-footer">${footerText}</div>` : ''}</div></div></div>`;
    }
};

// Attach to window
window.MessageParser = MessageParser;

export { MessageParser };
