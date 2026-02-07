/**
 * PlexiChat Message Handling
 */

// Track when messages were last fetched from server per channel
const messagesFetchedAt = {};
// Configurable cache TTL - default 2 minutes for better performance
let MESSAGES_CACHE_TTL_MS = 120000;

/**
 * Get presence status for a message author
 * Checks relationships (friends) and server members for presence data
 */
function getAuthorPresence(authorId) {
  const authorIdStr = String(authorId);

  // Check if it's the current user
  if (authorIdStr === String(AppState.currentUser?.id)) {
    return "online";
  }

  // Check relationships (friends)
  const rel = AppState.relationships?.find(
    (r) => String(r.user_id) === authorIdStr
  );
  if (rel?.presence?.status) {
    return rel.presence.status;
  }

  // Check server members
  if (AppState.currentServer?.id) {
    const members = AppState.members?.[AppState.currentServer.id] || [];
    const member = members.find(
      (m) => String(m.user_id || m.id) === authorIdStr
    );
    if (member?.presence?.status) {
      return member.presence.status;
    }
  }

  return "offline";
}

/**
 * Configure message cache TTL
 * @param {number} ttlMs - TTL in milliseconds
 */
function setMessagesCacheTTL(ttlMs) {
  MESSAGES_CACHE_TTL_MS = ttlMs;
}

async function loadMessages(channelId) {
  const list = document.getElementById("messages-list");
  if (!list) return;

  // Clear messages list immediately to prevent showing old channel messages
  list.innerHTML = '<div class="loading-messages">Loading messages...</div>';

  const cached = await getCachedMessages(channelId);
  const now = Date.now();
  const lastFetch = messagesFetchedAt[channelId] || 0;
  const cacheIsFresh = now - lastFetch < MESSAGES_CACHE_TTL_MS;

  if (cached.length > 0) {
    AppState.messages[channelId] = cached;
    renderMessages(channelId);

    // If cache is fresh, skip the API call entirely
    if (cacheIsFresh) {
      scrollToBottom(true);
      setupScrollListener(list);
      return;
    }
  }

  const result = await PlexiAPI.getMessages(channelId, 50);
  if (result.error) {
    if (cached.length === 0) {
      list.innerHTML = '<div class="no-messages">Failed to load messages</div>';
    }
    return;
  }

  const messages = Array.isArray(result) ? result : [];
  messages.sort((a, b) => a.created_at - b.created_at);

  AppState.messages[channelId] = messages;
  messagesFetchedAt[channelId] = Date.now(); // Track fetch time
  await cacheMessages(channelId, messages);
  renderMessages(channelId);

  // Scroll to bottom after loading
  scrollToBottom(true);

  // Setup scroll listener for scroll-to-bottom button
  setupScrollListener(list);
}

// Virtual scrolling configuration
const VIRTUAL_SCROLL_ENABLED = true;
const VIRTUAL_SCROLL_BUFFER = 20; // Messages to render above/below viewport
const MESSAGE_HEIGHT_ESTIMATE = 80; // Estimated height per message in pixels

function renderMessages(channelId) {
  const list = document.getElementById("messages-list");
  if (!list) return;

  const messages = AppState.messages[channelId] || [];

  if (messages.length === 0) {
    list.innerHTML =
      '<div class="no-messages">No messages yet. Start the conversation!</div>';
    return;
  }

  // Implementation of a "partial render" for better performance
  // We render the last N messages fully, and the rest as placeholders
  const INITIAL_RENDER_COUNT = 100;
  const totalCount = messages.length;
  const startIndex = Math.max(0, totalCount - INITIAL_RENDER_COUNT);
  
  const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (localStorage.getItem('plexichat-compact-messages-enabled') !== 'false');
  const COMPACT_THRESHOLD = 5 * 60 * 1000;

  // Create document fragment for better performance
  const fragment = document.createDocumentFragment();

  // Add placeholders for messages that aren't rendered yet
  if (startIndex > 0) {
    const placeholder = document.createElement("div");
    placeholder.className = "messages-load-more-placeholder";
    placeholder.style.height = `${startIndex * MESSAGE_HEIGHT_ESTIMATE}px`;
    placeholder.innerHTML = `<button class="btn-load-more" onclick="renderFullConversation('${channelId}')">Load older messages (${startIndex})</button>`;
    fragment.appendChild(placeholder);
  }

  // Render the initial batch
  messages.slice(startIndex).forEach((msg, i) => {
    const globalIndex = startIndex + i;
    let shouldCompact = false;
    if (compactEnabled && globalIndex > 0) {
      const prev = messages[globalIndex - 1];
      const timeDiff = Math.abs(new Date(msg.created_at) - new Date(prev.created_at));
      if (String(msg.author_id) === String(prev.author_id) && timeDiff < COMPACT_THRESHOLD && !msg.reply_to_id) {
        shouldCompact = true;
      }
    }
    
    const temp = document.createElement("div");
    temp.innerHTML = createMessageHTML(msg, shouldCompact);
    const el = temp.firstElementChild;
    setupMessageEventHandlers(el, msg);
    
    // Load avatar
    const avatarEl = el.querySelector('.message-avatar');
    if (avatarEl && typeof loadAvatarByUserId === 'function') {
      loadAvatarByUserId(avatarEl, msg.author_id);
    }
    
    fragment.appendChild(el);
  });

  list.innerHTML = "";
  list.appendChild(fragment);
}

/**
 * Renders all messages in a channel (called when user wants to see history)
 */
function renderFullConversation(channelId) {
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
    return createMessageHTML(msg, shouldCompact);
  }).join("");

  list.querySelectorAll(".message").forEach((el) => {
    const msgId = el.dataset.messageId;
    const msg = messages.find((m) => String(m.id) === String(msgId));
    if (msg) setupMessageEventHandlers(el, msg);
    const avatarEl = el.querySelector('.message-avatar');
    if (avatarEl && msg && typeof loadAvatarByUserId === 'function') {
      loadAvatarByUserId(avatarEl, msg.author_id);
    }
  });
}

/**
 * Simple debounce utility
 */
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

/**
 * Scroll to bottom of messages list
 */
function scrollToBottom(force = false) {
  const list = document.getElementById("messages-list");
  const container = list?.closest(".messages-container") || list?.parentElement;
  if (!container) return;

  const doScroll = () => {
    container.scrollTop = container.scrollHeight;
  };

  // Immediate scroll
  requestAnimationFrame(doScroll);

  // If force is true, we setup a ResizeObserver to catch any height changes (like images loading)
  // and keep us pinned to the bottom for a few seconds.
  if (force) {
    if (container._scrollResizeObserver) {
      container._scrollResizeObserver.disconnect();
    }

    let observerTimeout = setTimeout(() => {
      if (container._scrollResizeObserver) {
        container._scrollResizeObserver.disconnect();
        container._scrollResizeObserver = null;
      }
    }, 5000); // Only watch for 5 seconds

    container._scrollResizeObserver = new ResizeObserver(() => {
      // Only keep pinned if we were already near the bottom
      // (This avoids jumping if the user manually scrolled up)
      if (isNearBottom(200)) {
        doScroll();
      }
    });

    container._scrollResizeObserver.observe(list);
    
    // Also double-check after a small delay
    setTimeout(doScroll, 100);
    setTimeout(doScroll, 500);
  }
}

/**
 * Check if user is near bottom of messages
 */
function isNearBottom(threshold = 150) {
  const list = document.getElementById("messages-list");
  const container = list?.closest(".messages-container") || list?.parentElement;
  if (!container) return true;
  return (
    container.scrollHeight - container.scrollTop <=
    container.clientHeight + threshold
  );
}

/**
 * Setup scroll listener for scroll-to-bottom button
 */
function setupScrollListener(list) {
  const container = list?.closest(".messages-container") || list?.parentElement;
  if (!container || container._scrollListenerSetup) return;
  container._scrollListenerSetup = true;

  // Create scroll-to-bottom button if it doesn't exist
  let scrollBtn = document.getElementById("scroll-to-bottom-btn");
  if (!scrollBtn) {
    scrollBtn = document.createElement("button");
    scrollBtn.id = "scroll-to-bottom-btn";
    scrollBtn.className = "scroll-to-bottom-btn hidden";
    scrollBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
                <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z"/>
            </svg>
            <span>Jump to bottom</span>
            <span class="new-messages-count"></span>
        `;
    scrollBtn.addEventListener("click", () => {
      scrollToBottom(true);
      scrollBtn.classList.add("hidden");
      scrollBtn.querySelector(".new-messages-count").textContent = "";
      AppState.unreadBelowCount = 0;
    });

    // Append to the list so it uses sticky positioning
    list.after(scrollBtn);
  }

  // Initialize unread count
  AppState.unreadBelowCount = 0;

  // Listen for scroll events on the container (which has overflow-y: auto)
  let lastAckTime = 0;
  let isLoadingOlder = false;

  container.addEventListener("scroll", async () => {
    const nearBottom = isNearBottom(50);
    const nearTop = container.scrollTop < 800;

    // Handle jump to bottom button visibility
    if (nearBottom) {
      scrollBtn.classList.add("hidden");
      AppState.unreadBelowCount = 0;
      scrollBtn.querySelector(".new-messages-count").textContent = "";
      
      // Auto-acknowledge if we just hit bottom and there are messages
      const channelId = AppState.currentChannel?.id;
      const messages = AppState.messages[channelId] || [];
      if (channelId && messages.length > 0) {
        const lastMsg = messages[messages.length - 1];
        const now = Date.now();
        // Throttle acks to once every 2 seconds per channel
        if (now - lastAckTime > 2000) {
          PlexiAPI.acknowledgeMessages(channelId, lastMsg.id).catch(() => {});
          lastAckTime = now;
        }
      }
    } else {
      scrollBtn.classList.remove("hidden");
    }

    // Transparent Infinite Scroll (Load older messages)
    if (nearTop && !isLoadingOlder) {
      const channelId = AppState.currentChannel?.id;
      const messages = AppState.messages[channelId] || [];
      
      if (channelId) {
        // 1. If we have unrendered local messages, render them first
        const hasPlaceholder = document.querySelector('.messages-load-more-placeholder');
        if (hasPlaceholder) {
            console.log('[InfiniteScroll] Expanding local conversation');
            const oldHeight = container.scrollHeight;
            renderFullConversation(channelId);
            const newHeight = container.scrollHeight;
            container.scrollTop = container.scrollTop + (newHeight - oldHeight);
            return;
        }

        // 2. Otherwise, fetch more from API
        if (messages.length >= 50) {
            isLoadingOlder = true;
            const oldestMsgId = messages[0].id;
            
            console.log(`[InfiniteScroll] Loading older messages before ${oldestMsgId}`);
            
            try {
              const result = await PlexiAPI.getMessages(channelId, 50, oldestMsgId);
              if (result && !result.error && Array.isArray(result) && result.length > 0) {
                const olderMessages = result.sort((a, b) => a.created_at - b.created_at);
                
                // Save scroll height to maintain position
                const oldScrollHeight = container.scrollHeight;
                const oldScrollTop = container.scrollTop;
                
                // Prepend messages to state
                AppState.messages[channelId] = [...olderMessages, ...messages];
                
                // Re-render
                renderMessages(channelId);
                
                // Restore scroll position
                const newScrollHeight = container.scrollHeight;
                container.scrollTop = oldScrollTop + (newScrollHeight - oldScrollHeight);
              }
            } catch (e) {
              console.error('[InfiniteScroll] Failed to load older messages:', e);
            } finally {
              // Add a small cooldown
              setTimeout(() => { isLoadingOlder = false; }, 1000);
            }
        }
      }
    }
  });
}

/**
 * Show new message indicator on scroll button
 */
function incrementUnreadBelow() {
  const scrollBtn = document.getElementById("scroll-to-bottom-btn");
  if (!scrollBtn || scrollBtn.classList.contains("hidden")) return;

  AppState.unreadBelowCount = (AppState.unreadBelowCount || 0) + 1;
  const countEl = scrollBtn.querySelector(".new-messages-count");
  if (countEl && AppState.unreadBelowCount > 0) {
    countEl.textContent =
      AppState.unreadBelowCount > 99 ? "99+" : AppState.unreadBelowCount;
  }
}

// Emoji lookup cache for O(1) lookups
let _emojiLookupMap = null;
let _emojiLookupServerId = null;

function _getEmojiLookupMap() {
  const currentServerId = AppState.currentServer?.id;
  // Rebuild map if server changed or emojis changed
  if (_emojiLookupServerId !== currentServerId || !_emojiLookupMap) {
    _emojiLookupMap = new Map();
    if (EmojiPicker.serverEmojis) {
      for (const emoji of EmojiPicker.serverEmojis) {
        _emojiLookupMap.set(String(emoji.id), emoji);
      }
    }
    _emojiLookupServerId = currentServerId;
  }
  return _emojiLookupMap;
}

function renderEmoji(emojiStr) {
  // Check if it's a custom emoji: <:name:id> or <a:name:id>
  const customMatch = emojiStr.match(/^<(a)?:([a-zA-Z0-9_]+):(\d+)>$/);
  if (customMatch) {
    const animated = customMatch[1] === "a";
    const name = customMatch[2];
    const id = customMatch[3];
    // O(1) lookup using Map
    const serverEmoji = _getEmojiLookupMap().get(id);
    if (serverEmoji && serverEmoji.url) {
      return `<img class="custom-emoji${animated ? " animated" : ""}" src="${
        serverEmoji.url
      }" alt=":${name}:" title=":${name}:">`;
    }
    // Fallback: show as text
    return `:${name}:`;
  }
  return emojiStr;
}

/**
 * Render message embeds (rich content like server invites)
 */
function renderEmbeds(embeds, isOwn = false) {
  if (!embeds || !Array.isArray(embeds) || embeds.length === 0) return '';
  
  return embeds.map(embed => {
    // Handle server invite embeds specially
    if (embed.type === 'server_invite' && embed.invite_code) {
      return renderServerInviteEmbed(embed, isOwn);
    }
    
    // Generic embed rendering
    return renderGenericEmbed(embed);
  }).join('');
}

/**
 * Render a server invite embed with join button
 */
function renderServerInviteEmbed(embed, isOwn = false) {
  const serverName = escapeHtml(embed.server_name || embed.title || 'Server');
  const description = escapeHtml(embed.description || '');
  const inviteCode = escapeHtml(embed.invite_code);
  const memberCount = embed.fields?.find(f => f.name === 'Members')?.value || '?';
  const thumbnailUrl = embed.thumbnail?.url || '';
  const serverId = embed.server_id || '';
  const color = embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865f2';
  
  // Generate fallback icon with server initials
  const serverInitials = serverName.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
  const fallbackColor = typeof getAvatarColor === 'function' ? getAvatarColor(serverId) : '#5865f2';
  
  // Check if we are already in this server
  const isJoined = serverId && AppState.servers.some(s => String(s.id) === String(serverId));
  
  // Use thumbnail if available, otherwise show fallback initials
  const thumbnailHtml = thumbnailUrl 
    ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt="Server icon" class="server-invite-icon" data-fallback-initials="${serverInitials}" data-fallback-color="${fallbackColor}"></div>`
    : `<div class="embed-thumbnail embed-thumbnail-fallback" style="background: ${fallbackColor}"><span>${serverInitials}</span></div>`;
  
  let actionButton = '';
  if (isOwn) {
    actionButton = `<button class="btn btn-secondary btn-sm" disabled>You sent this</button>`;
  } else if (isJoined) {
    actionButton = `<button class="btn btn-success btn-sm" onclick="selectServer('${serverId}')">Already Joined</button>`;
  } else {
    actionButton = `
      <button class="btn btn-primary btn-sm join-server-btn" data-invite-code="${inviteCode}" title="Join this server">
        Join Server
      </button>
    `;
  }

  const greyedClass = isOwn ? ' greyed-out' : '';

  return `
    <div class="message-embed server-invite-embed${greyedClass}" style="border-left-color: ${color}">
      <div class="embed-content">
        ${thumbnailHtml}
        <div class="embed-body">
          <div class="embed-header">
            <span class="embed-title">${serverName}</span>
          </div>
          ${description ? `<div class="embed-description">${description}</div>` : ''}
          <div class="embed-fields">
            <div class="embed-field inline">
              <span class="field-name">Members</span>
              <span class="field-value">${memberCount}</span>
            </div>
          </div>
          <div class="embed-actions">
            ${actionButton}
          </div>
        </div>
      </div>
    </div>
  `;
}

/**
 * Render a generic embed
 */
function renderGenericEmbed(embed) {
  const title = embed.title ? escapeHtml(embed.title) : '';
  const description = embed.description ? escapeHtml(embed.description) : '';
  const color = embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#5865f2';
  const thumbnailUrl = embed.thumbnail?.url || '';
  const imageUrl = embed.image?.url || '';
  const footerText = embed.footer?.text ? escapeHtml(embed.footer.text) : '';
  
  let fieldsHtml = '';
  if (embed.fields && Array.isArray(embed.fields)) {
    fieldsHtml = `<div class="embed-fields">${embed.fields.map(field => `
      <div class="embed-field ${field.inline ? 'inline' : ''}">
        <span class="field-name">${escapeHtml(field.name || '')}</span>
        <span class="field-value">${escapeHtml(field.value || '')}</span>
      </div>
    `).join('')}</div>`;
  }
  
  return `
    <div class="message-embed" style="border-left-color: ${color}">
      <div class="embed-content">
        ${thumbnailUrl ? `<div class="embed-thumbnail"><img src="${thumbnailUrl}" alt="" onerror="this.style.display='none'"></div>` : ''}
        <div class="embed-body">
          ${title ? `<div class="embed-header"><span class="embed-title">${title}</span></div>` : ''}
          ${description ? `<div class="embed-description">${description}</div>` : ''}
          ${fieldsHtml}
          ${imageUrl ? `<div class="embed-image"><img src="${imageUrl}" alt="" loading="lazy"></div>` : ''}
          ${footerText ? `<div class="embed-footer">${footerText}</div>` : ''}
        </div>
      </div>
    </div>
  `;
}

function renderMessageContent(content) {
  if (!content) return "";

  // The server already escapes/sanitizes content, so we don't need to call escapeHtml here.
  // Double escaping causes issues with <> and other characters.
  let html = content;

  // Replace custom emoji patterns with images (using O(1) lookup)
  html = html.replace(
    /&lt;(a)?:([a-zA-Z0-9_]+):(\d+)&gt;/g,
    (match, animated, name, id) => {
      const serverEmoji = _getEmojiLookupMap().get(id);
      if (serverEmoji && serverEmoji.url) {
        const animClass = animated ? " animated" : "";
        return `<img class="custom-emoji inline${animClass}" src="${serverEmoji.url}" alt=":${name}:" title=":${name}:">`;
      }
      return `:${name}:`;
    }
  );

  // Render attachment links as actual media/downloads
  // Pattern: [Attachment: filename](url)
  html = html.replace(
    /\[Attachment: ([^\]]+)\]\(([^)]+)\)/g,
    (match, filename, url) => {
      // Resolve relative URLs to API server and add auth token
      let resolvedUrl = url;
      
      // REROUTE: If it's a direct S3/Supabase URL, route it through our proxy instead
      // This fixes historical messages that stored raw S3 URLs in markdown
      if (url.includes('supabase.co') && url.includes('/s3/')) {
        const urlFilename = url.split('/').pop().split('?')[0];
        resolvedUrl = '/api/v1/media/attachments/' + urlFilename;
      }

      if (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/")) {
        const apiBase = PlexiAPI.baseUrl
          ? PlexiAPI.baseUrl.replace(/\/api\/v1$/, "")
          : "";
        resolvedUrl = apiBase + resolvedUrl;
      }
      // SECURITY: Token is NOT added to URL - use fetch with Authorization header instead
      // Query param tokens are logged in server logs, browser history, and referrer headers

      return renderAttachment(filename, resolvedUrl);
    }
  );

  // Also handle plain URLs to media files (inline images)
  // Use a strict lookbehind to avoid matching URLs in attributes
  html = html.replace(
    /(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+\.(jpg|jpeg|png|gif|webp))/gi,
    (match, url) => {
      return `<div class="attachment attachment-image inline-image">
            <a href="${url}" target="_blank" rel="noopener">
                <img src="${url}" alt="Image" loading="lazy" class="attachment-preview" crossorigin="use-credentials">
            </a>
        </div>`;
    }
  );

  // Auto-link remaining plain URLs
  // Use a strict lookbehind to avoid matching URLs inside ANY attribute or existing tag
  html = html.replace(
    /(?<!href=["']|src=["']|data-[^=]*=["']|">|=['"])(https?:\/\/[^\s<"']+)/gi,
    (match, url) => {
      return `<a href="${url}" target="_blank" rel="noopener" class="message-link">${url}</a>`;
    }
  );

  // Render @mentions
  if (typeof renderMentions === "function") {
    html = renderMentions(html);
  }

  return html;
}

/**
 * Render a single attachment HTML
 */
function renderAttachment(filename, url, hash = null) {
  const ext = filename.split(".").pop().toLowerCase();
  const imageExts = ["jpg", "jpeg", "png", "gif", "webp", "svg"];
  const videoExts = ["mp4", "webm", "mov", "avi"];
  const audioExts = ["mp3", "wav", "ogg", "flac", "m4a"];
  const textExts = [
    "txt", "md", "json", "xml", "csv", "log", "ini", "cfg", "yaml", "yml",
    "html", "css", "js", "ts", "py", "java", "c", "cpp", "h", "hpp",
    "sh", "bat", "ps1", "sql", "rb", "go", "rs", "php",
  ];
  const pdfExts = ["pdf"];

  // Resolve relative URLs to API server
  let resolvedUrl = url;
  if (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/")) {
    const apiBase = PlexiAPI.baseUrl ? PlexiAPI.baseUrl.replace(/\/api\/v1$/, "") : "";
    resolvedUrl = apiBase + resolvedUrl;
  }

  // Download URL with download=1 param to force download
  const downloadUrl = resolvedUrl + (resolvedUrl.includes("?") ? "&" : "?") + "download=1";
  
  // Escape for attribute use
  const attrUrl = resolvedUrl.replace(/"/g, '&quot;');
  const attrDownloadUrl = downloadUrl.replace(/"/g, '&quot;');
  const attrHash = hash ? hash.replace(/"/g, '&quot;') : '';

  if (imageExts.includes(ext)) {
    const safeFilename = escapeHtml(filename);
    return `<div class="attachment attachment-image" data-attachment-url="${attrUrl}" data-attachment-filename="${safeFilename}" data-attachment-hash="${attrHash}">
            <a href="${attrUrl}" target="_blank" rel="noopener" class="attachment-preview-link">
                <img src="${attrUrl}" alt="${safeFilename}" loading="lazy" class="attachment-preview" crossorigin="use-credentials" onerror="this.parentElement.innerHTML='<div class=\\'attachment-error\\'>Failed to load image</div>'">
            </a>
            <div class="attachment-actions-overlay">
                <button class="attachment-report-btn" title="Report Image" data-url="${attrUrl}">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6h-5.6z"/></svg>
                </button>
            </div>
            <div class="attachment-footer">
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn" title="Download">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                </a>
            </div>
        </div>`;
  } else if (videoExts.includes(ext)) {
    const safeFilename = escapeHtml(filename);
    const videoType = ext === "mov" ? "quicktime" : ext;
    return `<div class="attachment attachment-video" data-attachment-hash="${attrHash}">
            <video controls preload="metadata" class="attachment-preview" crossorigin="use-credentials">
                <source src="${attrUrl}" type="video/${videoType}">
                Your browser does not support video playback.
            </video>
            <div class="attachment-footer">
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn" title="Download">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                </a>
            </div>
        </div>`;
  } else if (audioExts.includes(ext)) {
    const safeFilename = escapeHtml(filename);
    const audioType = ext === "m4a" ? "mp4" : ext;
    return `<div class="attachment attachment-audio" data-attachment-hash="${attrHash}">
            <div class="audio-preview-container">
                <div class="audio-icon">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
                </div>
                <div class="audio-info">
                    <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>
                    <audio controls preload="metadata" crossorigin="use-credentials">
                        <source src="${attrUrl}" type="audio/${audioType}">
                        Your browser does not support audio playback.
                    </audio>
                </div>
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download-btn" title="Download">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                </a>
            </div>
        </div>`;
  } else if (textExts.includes(ext)) {
    const safeFilename = escapeHtml(filename);
    const uniqueId = "text-preview-" + Math.random().toString(36).substr(2, 9);
    // Queue text file fetch for preview
    setTimeout(() => fetchTextPreview(uniqueId, resolvedUrl), 0);
    return `<div class="attachment attachment-text" data-attachment-hash="${attrHash}">
            <div class="text-preview-header">
                <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>
                <a href="${attrDownloadUrl}" download="${safeFilename}" class="text-download-btn" title="Download">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                </a>
            </div>
            <pre class="text-preview-content" id="${uniqueId}"><code>Loading...</code></pre>
        </div>`;
  } else if (pdfExts.includes(ext)) {
    const safeFilename = escapeHtml(filename);
    return `<div class="attachment attachment-pdf" title="Click to preview PDF" data-attachment-hash="${attrHash}">
            <div class="pdf-preview-card">
                <div class="pdf-icon clickable-pdf" data-url="${attrUrl}" data-filename="${safeFilename}">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="32" height="32"><path d="M20 2H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8.5 7.5c0 .83-.67 1.5-1.5 1.5H9v2H7.5V7H10c.83 0 1.5.67 1.5 1.5v1zm5 2c0 .83-.67 1.5-1.5 1.5h-2.5V7H15c.83 0 1.5.67 1.5 1.5v3zm4-3H19v1h1.5V11H19v2h-1.5V7h3v1.5zM9 9.5h1v-1H9v1zM4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm10 5.5h1v-3h-1v3z"/></svg>
                </div>
                <div class="pdf-info">
                    <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-name" title="Download ${safeFilename}">${safeFilename}</a>
                    <a href="${attrDownloadUrl}" download="${safeFilename}" class="pdf-download" title="Download ${safeFilename}">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                    </a>
                </div>
            </div>
        </div>`;
  } else {
    const safeFilename = escapeHtml(filename);
    return `<div class="attachment attachment-file" data-attachment-hash="${attrHash}">
            <a href="${attrDownloadUrl}" download="${safeFilename}" class="attachment-download" title="Download ${safeFilename}">
                <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zm-3-7v4h-2v-4H9l4-4 4 4h-4z"/></svg>
                <span>${safeFilename}</span>
            </a>
        </div>`;
  }
}

function createMessageHTML(message, shouldCompact = false) {
  const isOwn = String(message.author_id) === String(AppState.currentUser?.id || AppState.currentUser?.user_id);
  const edited = message.edited_at
    ? '<span class="message-edited">(edited)</span>'
    : "";

  let replyRef = "";
  if (message.reply_to_id) {
    // Try to find the reply message in current channel's messages
    const channelId = message.channel_id || AppState.currentChannel?.id;
    const replyMsg = AppState.messages[channelId]?.find(
      (m) => String(m.id) === String(message.reply_to_id)
    );
    if (replyMsg) {
      replyRef = `<div class="message-reply-ref" data-reply-id="${
        message.reply_to_id
      }">
                <svg class="reply-icon" viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg>
                <span class="reply-author">${escapeHtml(
                  replyMsg.author_username || "Unknown"
                )}</span>
                <span class="reply-preview">${escapeHtml(
                  (replyMsg.content || "").substring(0, 50)
                )}${replyMsg.content?.length > 50 ? "..." : ""}</span>
            </div>`;
    } else {
      // Show placeholder for reply to message not in cache
      replyRef = `<div class="message-reply-ref" data-reply-id="${message.reply_to_id}">
                <svg class="reply-icon" viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg>
                <span class="reply-preview reply-not-loaded">Click to load original message</span>
            </div>`;
    }
  }

  let reactions = "";
  if (message.reactions && message.reactions.length > 0) {
    reactions = `<div class="message-reactions">
            ${message.reactions
              .map(
                (r) => `
                <div class="reaction${r.me ? " me" : ""}" data-emoji="${
                  r.emoji
                }" title="${r.me ? "You" : "Someone"} reacted with ${r.emoji}">
                    <span class="reaction-emoji">${r.emoji}</span>
                    <span class="reaction-count">${r.count}</span>
                </div>
            `
              )
              .join("")}
        </div>`;
  }

  // Build avatar - always use user ID to construct URL
  const authorName = message.author_username || "Unknown User";
  const initials = typeof getAvatarInitials === 'function' ? getAvatarInitials(authorName) : authorName.charAt(0).toUpperCase();
  
  // Use current user ID for own messages to ensure consistency in real-time
  const displayAuthorId = isOwn ? (AppState.currentUser?.id || AppState.currentUser?.user_id || message.author_id) : message.author_id;
  const avatarColor = getAvatarColor(displayAuthorId);

  // Get author presence status
  const authorPresence = getAuthorPresence(displayAuthorId);
  const presenceClass = authorPresence || "offline";

  // System messages (author_id '0') should NEVER be compacted
  const isSystem = String(message.author_id) === "0";
  const actuallyCompact = shouldCompact && !isSystem;

  const compactClass = actuallyCompact ? " message-compact" : "";
  const hoverTimestampHtml = `
    <div class="message-gutter-compact">
        <span class="message-hover-timestamp" title="${formatTimestamp(message.created_at)}">${formatTimestamp(message.created_at, true)}</span>
    </div>`;

  return `
        <div class="message${compactClass}" data-message-id="${message.id}" data-author-id="${
    message.author_id
  }">
            ${!actuallyCompact ? `
            <div class="message-avatar clickable-avatar" style="background: ${avatarColor}" data-user-id="${
    message.author_id
  }" title="View profile">
                <span class="avatar-initials">${initials}</span>
                <span class="presence-dot ${presenceClass}"></span>
            </div>
            ` : hoverTimestampHtml}
            <div class="message-content">
                ${replyRef}
                ${!actuallyCompact ? `
                <div class="message-header">
                    <span class="message-author clickable-author" data-user-id="${
                      message.author_id
                    }" title="View profile">${escapeHtml(
    message.author_username || "Unknown User"
  )}</span>
                    <span class="message-timestamp">${formatTimestamp(
                      message.created_at
                    )}</span>
                    ${(() => {
                        if (!isOwn || isSystem) return "";
                        // Respect user preference for read receipts
                        if (AppState.messagingSettings && AppState.messagingSettings.read_receipts_enabled === false) return "";
                        
                        if (message.read_count > 0) {
                            return `<span class="status-icon read" title="Read by others">✓✓</span>`;
                        }
                        if (message.delivery_count > 0) {
                            return '<span class="status-icon delivered" title="Delivered to others">✓✓</span>';
                        }
                        return '<span class="status-icon sent" title="Sent">✓</span>';
                    })()}
                </div>
                ` : ""}
                <div class="message-text">${renderMessageContent(
                  message.content
                )}${edited}</div>
                ${(() => {
                    if (!message.attachments || message.attachments.length === 0) return "";
                    // Only render attachments that are NOT already in the content via markdown
                    const content = message.content || "";
                    const rendered = message.attachments
                        .filter(att => !content.includes(att.url))
                        .map(att => renderAttachment(att.filename, att.url, att.hash))
                        .join("");
                    return rendered ? `<div class="message-attachments">${rendered}</div>` : "";
                })()}
                ${renderEmbeds(message.embeds, isOwn)}
                ${reactions}
            </div>
            <div class="message-actions">
                <button class="icon-btn emoji-btn" title="Add Reaction">😀</button>
                <button class="icon-btn reply-btn" title="Reply">↩</button>
                ${
                  isOwn
                    ? '<button class="icon-btn edit-btn" title="Edit">✏️</button>'
                    : ""
                }
                ${
                  isOwn
                    ? '<button class="icon-btn delete-btn" title="Delete">🗑️</button>'
                    : ""
                }
            </div>
        </div>
    `;
}

function setupMessageEventHandlers(element, message) {
  const emojiBtn = element.querySelector(".emoji-btn");
  const replyBtn = element.querySelector(".reply-btn");
  const editBtn = element.querySelector(".edit-btn");
  const deleteBtn = element.querySelector(".delete-btn");

  emojiBtn?.addEventListener("click", (e) => {
    const rect = e.target.getBoundingClientRect();
    const serverId = AppState.currentServer?.id;
    EmojiPicker.show(
      rect.left,
      rect.top,
      (emoji) => addReaction(message.id, emoji),
      serverId
    );
  });

  replyBtn?.addEventListener("click", () => setReplyTo(message));
  editBtn?.addEventListener('click', () => startEditMessage(message));
  deleteBtn?.addEventListener('click', () => deleteMessage(message.id));

  // Handle read status clicks to show readers list
  const statusIcon = element.querySelector(".status-icon.read");
  statusIcon?.addEventListener("click", (e) => {
    e.stopPropagation();
    showReadersList(message);
  });

  element.querySelectorAll(".reaction").forEach((el) => {
    el.addEventListener("click", () =>
      toggleReaction(message.id, el.dataset.emoji)
    );
  });

  // Handle image report buttons
  element.querySelectorAll(".attachment-report-btn").forEach((btn, index) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Find the attachment index based on the button's position
      const attachmentDiv = btn.closest(".attachment-image");
      const allAttachments = element.querySelectorAll(".attachment-image");
      const attachmentIndex = Array.from(allAttachments).indexOf(attachmentDiv);
      
      // Create a pseudo-message with attachments for the report modal
      const attachments = Array.from(allAttachments).map((att, i) => ({
        url: att.dataset.attachmentUrl,
        filename: att.dataset.attachmentFilename,
        hash: att.dataset.attachmentHash || message.attachments?.[i]?.hash || message.attachments?.[i]?.checksum || null
      }));
      
      const reportMessage = {
        ...message,
        attachments: attachments.length > 0 ? attachments : message.attachments || []
      };
      
      showReportImageModal(reportMessage, attachmentIndex >= 0 ? attachmentIndex : 0);
    });
  });

  // Handle server invite embed buttons
  element.querySelectorAll(".join-server-btn").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const inviteCode = btn.dataset.inviteCode;
      if (inviteCode && typeof joinServer === 'function') {
        btn.disabled = true;
        btn.textContent = 'Joining...';
        const result = await joinServer(inviteCode);
        if (result) {
          btn.textContent = 'Joined!';
          btn.classList.add('success');
        } else {
          btn.textContent = 'Join Server';
          btn.disabled = false;
        }
      }
    });
  });

  // Handle PDF preview clicks
  element.querySelectorAll(".clickable-pdf").forEach((card) => {
    card.addEventListener("click", (e) => {
      e.stopPropagation();
      const url = card.dataset.url;
      const filename = card.dataset.filename;
      if (typeof openPdfPreview === 'function') {
        openPdfPreview(url, filename);
      }
    });
  });
  
  // Handle server invite icon load errors - show fallback initials
  element.querySelectorAll(".server-invite-icon").forEach((img) => {
    img.addEventListener("error", () => {
      const initials = img.dataset.fallbackInitials || '?';
      const color = img.dataset.fallbackColor || '#5865f2';
      const parent = img.parentElement;
      if (parent) {
        parent.classList.add('embed-thumbnail-fallback');
        parent.style.background = color;
        parent.innerHTML = `<span>${initials}</span>`;
      }
    });
  });

  const replyRef = element.querySelector(".message-reply-ref");
  replyRef?.addEventListener("click", () =>
    scrollToMessage(replyRef.dataset.replyId)
  );

  // Add click handlers for author name and avatar to open profile
  const authorEl = element.querySelector(".clickable-author");
  const avatarEl = element.querySelector(".clickable-avatar");

  const openAuthorProfile = () => {
    const userId = message.author_id;
    // Create a member-like object for showMemberProfile
    const memberData = {
      user_id: userId,
      id: userId,
      username: message.author_username,
      avatar_url: message.author_avatar_url || message.avatar_url,
    };
    if (typeof showMemberProfile === "function") {
      showMemberProfile(memberData);
    }
  };

  authorEl?.addEventListener("click", openAuthorProfile);
  avatarEl?.addEventListener("click", openAuthorProfile);

  element.addEventListener("contextmenu", (e) =>
    showMessageContextMenu(e, message)
  );
}

function showMessageContextMenu(e, message) {
  e.preventDefault();
  const isOwn = message.author_id === AppState.currentUser?.id;
  const isPinned = message.pinned;

  const items = [
    { label: "Reply", action: "reply", handler: () => setReplyTo(message) },
    {
      label: "Add Reaction",
      action: "react",
      handler: () => {
        const serverId = AppState.currentServer?.id;
        EmojiPicker.show(
          e.clientX,
          e.clientY,
          (emoji) => addReaction(message.id, emoji),
          serverId
        );
      },
    },
    {
      label: "Copy Text",
      action: "copy",
      handler: () => {
        navigator.clipboard.writeText(message.content || "");
        showToast("Copied to clipboard", "success");
      },
    },
    {
      label: "Copy Message ID",
      action: "copy-id",
      handler: () => {
        navigator.clipboard.writeText(message.id);
        showToast("Message ID copied", "success");
      },
    },
    { separator: true },
    {
      label: isPinned ? "Unpin Message" : "Pin Message",
      action: "pin",
      handler: () =>
        isPinned ? unpinMessage(message.id) : pinMessage(message.id),
    },
  ];

  // Add report options for messages (not own messages)
  if (!isOwn) {
    items.push({ separator: true });
    // Report message (text content)
    items.push({
      label: "Report Message",
      action: "report-message",
      danger: true,
      handler: () => showReportMessageModal(message),
    });
    // Report attachment (if has attachments)
    if (message.attachments && message.attachments.length > 0) {
      items.push({
        label: "Report Attachment",
        action: "report-attachment",
        danger: true,
        handler: () => showReportContentModal(message),
      });
    }
  }

  if (isOwn) {
    items.push({ separator: true });
    items.push({
      label: "Edit",
      action: "edit",
      handler: () => startEditMessage(message),
    });
    items.push({
      label: "Delete",
      action: "delete",
      danger: true,
      handler: () => deleteMessage(message.id),
    });
  }

  ContextMenu.show(e.clientX, e.clientY, items);
}

async function pinMessage(messageId) {
  if (!AppState.currentChannel) return;

  const result = await PlexiAPI.pinMessage(
    AppState.currentChannel.id,
    messageId
  );
  if (result.error) {
    showToast("Failed to pin message: " + result.error.message, "error");
    return;
  }

  // Update local state
  const messages = AppState.messages[AppState.currentChannel.id] || [];
  const message = messages.find((m) => m.id === messageId);
  if (message) message.pinned = true;

  showToast("Message pinned", "success");
}

async function unpinMessage(messageId) {
  if (!AppState.currentChannel) return;

  const result = await PlexiAPI.unpinMessage(
    AppState.currentChannel.id,
    messageId
  );
  if (result.error) {
    showToast("Failed to unpin message: " + result.error.message, "error");
    return;
  }

  // Update local state
  const messages = AppState.messages[AppState.currentChannel.id] || [];
  const message = messages.find((m) => m.id === messageId);
  if (message) message.pinned = false;

  showToast("Message unpinned", "success");
}

async function showPinnedMessages() {
  if (!AppState.currentChannel) {
    showToast("Select a channel first", "error");
    return;
  }

  const result = await PlexiAPI.getPinnedMessages(AppState.currentChannel.id);
  if (result.error) {
    showToast(
      "Failed to load pinned messages: " + result.error.message,
      "error"
    );
    return;
  }

  const pinnedMessages = Array.isArray(result) ? result : [];
  showPinnedMessagesModal(pinnedMessages);
}

function showPinnedMessagesModal(messages) {
  let modal = document.getElementById("pinned-messages-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "pinned-messages-modal";
    modal.className = "modal hidden";
    modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Pinned Messages</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="pinned-messages-list" id="pinned-messages-list"></div>
            </div>
        `;
    document.body.appendChild(modal);

    modal
      .querySelector(".modal-overlay")
      .addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => modal.classList.add("hidden"));
    });
  }

  const list = modal.querySelector("#pinned-messages-list");

  if (messages.length === 0) {
    list.innerHTML =
      '<div class="empty-state"><p>No pinned messages in this channel.</p></div>';
  } else {
    list.innerHTML = messages
      .map(
        (msg) => `
            <div class="pinned-message" data-message-id="${msg.id}">
                <div class="pinned-message-header">
                    <span class="pinned-author">${escapeHtml(
                      msg.author_username || "Unknown"
                    )}</span>
                    <span class="pinned-time">${formatTimestamp(
                      msg.created_at
                    )}</span>
                </div>
                <div class="pinned-content">${escapeHtml(
                  msg.content || ""
                )}</div>
                <div class="pinned-actions">
                    <button class="btn btn-small btn-secondary jump-btn">Jump to Message</button>
                    <button class="btn btn-small btn-secondary unpin-btn">Unpin</button>
                </div>
            </div>
        `
      )
      .join("");

    list.querySelectorAll(".pinned-message").forEach((el) => {
      const msgId = el.dataset.messageId;
      el.querySelector(".jump-btn").addEventListener("click", () => {
        modal.classList.add("hidden");
        scrollToMessage(msgId);
      });
      el.querySelector(".unpin-btn").addEventListener("click", async () => {
        await unpinMessage(msgId);
        el.remove();
        if (list.querySelectorAll(".pinned-message").length === 0) {
          list.innerHTML =
            '<div class="empty-state"><p>No pinned messages in this channel.</p></div>';
        }
      });
    });
  }

  modal.classList.remove("hidden");
}

/**
 * Search messages - tries client-side first, falls back to server
 * @param {string} query - Search query
 * @param {boolean} forceServer - Force server-side search
 * @returns {Array} - Matching messages
 */
async function searchMessages(query, forceServer = false) {
  if (!AppState.currentChannel) {
    showToast("Select a channel first", "error");
    return [];
  }

  if (!query || query.trim().length < 2) {
    showToast("Search query must be at least 2 characters", "error");
    return [];
  }

  const searchTerm = query.trim().toLowerCase();
  const channelId = AppState.currentChannel.id;

  // Try client-side search first if we have cached messages
  if (!forceServer) {
    const cachedMessages = AppState.messages[channelId] || [];
    const indexedDbMessages = await getCachedMessages(channelId, 500);

    // Merge and deduplicate
    const allMessages = [...cachedMessages];
    for (const msg of indexedDbMessages) {
      if (!allMessages.find((m) => String(m.id) === String(msg.id))) {
        allMessages.push(msg);
      }
    }

    if (allMessages.length > 0) {
      const clientResults = allMessages.filter((msg) => {
        const content = (msg.content || "").toLowerCase();
        const author = (msg.author_username || "").toLowerCase();
        return content.includes(searchTerm) || author.includes(searchTerm);
      });

      // Sort by relevance (exact match first) then by date
      clientResults.sort((a, b) => {
        const aContent = (a.content || "").toLowerCase();
        const bContent = (b.content || "").toLowerCase();
        const aExact = aContent.includes(searchTerm);
        const bExact = bContent.includes(searchTerm);
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;
        return b.created_at - a.created_at;
      });

      // If we found results locally, return them
      if (clientResults.length > 0) {
        console.log(`Client-side search found ${clientResults.length} results`);
        return clientResults.slice(0, 25);
      }
    }
  }

  // Fall back to server search
  const result = await PlexiAPI.searchMessages(channelId, query.trim());
  if (result.error) {
    showToast("Search failed: " + result.error.message, "error");
    return [];
  }

  return Array.isArray(result) ? result : [];
}

function showSearchModal() {
  let modal = document.getElementById("search-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "search-modal";
    modal.className = "modal hidden";
    modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Search Messages</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="search-container">
                    <div class="form-group">
                        <input type="text" id="search-input" placeholder="Search messages..." autocomplete="off">
                    </div>
                    <div class="search-results" id="search-results"></div>
                </div>
            </div>
        `;
    document.body.appendChild(modal);

    modal
      .querySelector(".modal-overlay")
      .addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => modal.classList.add("hidden"));
    });

    let searchTimeout = null;
    const searchInput = modal.querySelector("#search-input");
    
    searchInput.addEventListener("input", (e) => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(async () => {
        const query = e.target.value;
        const results = await searchMessages(query);
        renderSearchResults(results);
      }, 300);
    });

    searchInput.addEventListener("keydown", async (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(searchTimeout);
        const query = e.target.value;
        const results = await searchMessages(query);
        renderSearchResults(results);
      }
    });
  }

  modal.querySelector("#search-input").value = "";
  modal.querySelector("#search-results").innerHTML =
    '<div class="empty-state"><p>Type to search messages...</p></div>';
  modal.classList.remove("hidden");
  modal.querySelector("#search-input").focus();
}

function renderSearchResults(messages) {
  const container = document.getElementById("search-results");
  if (!container) return;

  if (messages.length === 0) {
    container.innerHTML =
      '<div class="empty-state"><p>No messages found.</p></div>';
    return;
  }

  container.innerHTML = messages
    .map(
      (msg) => `
        <div class="search-result" data-message-id="${msg.id}">
            <div class="search-result-header">
                <span class="search-author">${escapeHtml(
                  msg.author_username || "Unknown"
                )}</span>
                <span class="search-time">${formatTimestamp(
                  msg.created_at
                )}</span>
            </div>
            <div class="search-content">${escapeHtml(msg.content || "")}</div>
        </div>
    `
    )
    .join("");

  container.querySelectorAll(".search-result").forEach((el) => {
    el.addEventListener("click", () => {
      document.getElementById("search-modal").classList.add("hidden");
      scrollToMessage(el.dataset.messageId);
    });
  });
}

async function sendMessage(content, replyToId = null, attachments = null) {
  if (!AppState.currentChannel) return;

  // Stop typing indicator when sending message
  if (typeof stopTypingIndicator === 'function') {
    stopTypingIndicator();
  }

  const result = await PlexiAPI.sendMessage(
    AppState.currentChannel.id,
    content,
    replyToId,
    attachments
  );
  if (result.error) {
    showToast("Failed to send message: " + result.error.message, "error");
    return;
  }

  // Add message to UI immediately (the server returns the created message)
  if (result && result.id) {
    // Ensure channel_id is set for proper handling
    result.channel_id = result.channel_id || AppState.currentChannel.id;
    // Mark as own message for immediate scroll
    result._isOwnMessage = true;
    handleNewMessage(result);
  }

  clearReplyTo();
}

async function editMessage(messageId, content) {
  if (!AppState.currentChannel) return;

  const result = await PlexiAPI.editMessage(
    AppState.currentChannel.id,
    messageId,
    content
  );
  if (result.error) {
    showToast("Failed to edit message: " + result.error.message, "error");
    return;
  }

  // Update message in UI
  if (result && result.id) {
    handleMessageUpdate(result);
  }

  // Clear edit state and UI
  cancelEdit();
  showToast("Message edited", "success");
}

async function deleteMessage(messageId) {
  if (!AppState.currentChannel) return;
  if (!confirm("Delete this message?")) return;

  const result = await PlexiAPI.deleteMessage(
    AppState.currentChannel.id,
    messageId
  );
  if (result.error) {
    showToast("Failed to delete message: " + result.error.message, "error");
    return;
  }

  // Remove message from UI
  handleMessageDelete({
    id: messageId,
    channel_id: AppState.currentChannel.id,
  });

  showToast("Message deleted", "success");
}

async function addReaction(messageId, emoji) {
  if (!AppState.currentChannel) return;

  const result = await PlexiAPI.addReaction(
    AppState.currentChannel.id,
    messageId,
    emoji
  );
  if (result.error) {
    showToast("Failed to add reaction: " + result.error.message, "error");
  }
}

async function removeReaction(messageId, emoji) {
  if (!AppState.currentChannel) return;

  const result = await PlexiAPI.removeReaction(
    AppState.currentChannel.id,
    messageId,
    emoji
  );
  if (result.error) {
    showToast("Failed to remove reaction: " + result.error.message, "error");
  }
}

async function toggleReaction(messageId, emoji) {
  if (!AppState.currentChannel) return;

  const messages = AppState.messages[AppState.currentChannel.id] || [];
  const message = messages.find((m) => m.id === messageId);
  const reaction = message?.reactions?.find((r) => r.emoji === emoji);

  if (reaction?.me) {
    await removeReaction(messageId, emoji);
  } else {
    await addReaction(messageId, emoji);
  }
}

function setReplyTo(message) {
  AppState.replyingTo = message;

  let indicator = document.querySelector(".reply-indicator");
  if (!indicator) {
    indicator = document.createElement("div");
    indicator.className = "reply-indicator";
    const inputContainer = document.getElementById("message-input-container");
    inputContainer?.insertBefore(indicator, inputContainer.firstChild);
  }

  indicator.innerHTML = `
        <span>Replying to</span>
        <span class="reply-author">${escapeHtml(
          message.author_username || "Unknown"
        )}</span>
        <span class="reply-content">${escapeHtml(
          (message.content || "").substring(0, 50)
        )}</span>
        <button class="cancel-reply">&times;</button>
    `;

  indicator
    .querySelector(".cancel-reply")
    .addEventListener("click", clearReplyTo);
  document.getElementById("message-input")?.focus();
}

function clearReplyTo() {
  AppState.replyingTo = null;
  document.querySelector(".reply-indicator")?.remove();
}

function startEditMessage(message) {
  AppState.editingMessage = message;
  const input = document.getElementById("message-input");
  const inputContainer = document.getElementById("message-input-container");

  if (input) {
    input.value = message.content || "";
    input.focus();
    input.dataset.editId = message.id;
  }

  // Add edit mode indicator
  if (inputContainer) {
    inputContainer.classList.add("editing-mode");

    // Remove existing edit indicator
    inputContainer.querySelector(".edit-indicator")?.remove();

    // Add new edit indicator
    const indicator = document.createElement("div");
    indicator.className = "edit-indicator";
    indicator.innerHTML = `
            <span class="edit-indicator-text">
                <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/>
                </svg>
                Editing message
            </span>
            <button type="button" class="cancel-edit" title="Cancel edit">✕</button>
        `;
    inputContainer.prepend(indicator);

    indicator
      .querySelector(".cancel-edit")
      .addEventListener("click", cancelEdit);
  }

  // Highlight the message being edited
  document
    .querySelectorAll(".message.editing")
    .forEach((el) => el.classList.remove("editing"));
  document
    .querySelector(`[data-message-id="${message.id}"]`)
    ?.classList.add("editing");
}

function cancelEdit() {
  AppState.editingMessage = null;
  const input = document.getElementById("message-input");
  const inputContainer = document.getElementById("message-input-container");

  if (input) {
    input.value = "";
    delete input.dataset.editId;
  }

  if (inputContainer) {
    inputContainer.classList.remove("editing-mode");
    inputContainer.querySelector(".edit-indicator")?.remove();
  }

  document
    .querySelectorAll(".message.editing")
    .forEach((el) => el.classList.remove("editing"));
}

function scrollToMessage(messageId) {
  let el = document.querySelector(`[data-message-id="${messageId}"]`);
  
  // If message not found in DOM, it might be truncated due to partial rendering
  if (!el && AppState.currentChannel) {
    const messages = AppState.messages[AppState.currentChannel.id] || [];
    if (messages.find(m => String(m.id) === String(messageId))) {
      console.log('Message not in DOM but in state, rendering full conversation');
      renderFullConversation(AppState.currentChannel.id);
      // Re-find after render
      el = document.querySelector(`[data-message-id="${messageId}"]`);
    }
  }

  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("highlight");
    setTimeout(() => el.classList.remove("highlight"), 2500);
  } else {
    showToast("Original message not found", "info");
  }
}

function handleNewMessage(data) {
  const channelId = data.channel_id;
  if (!AppState.messages[channelId]) {
    AppState.messages[channelId] = [];
  }

  // Check for duplicates using string comparison to handle type mismatches
  if (
    !AppState.messages[channelId].find((m) => String(m.id) === String(data.id))
  ) {
    AppState.messages[channelId].push(data);

    // Compare channel IDs as strings to handle type mismatches
    const currentChannelId = AppState.currentChannel?.id;
    if (currentChannelId && String(currentChannelId) === String(channelId)) {
      const list = document.getElementById("messages-list");
      if (list) {
        // Check if user was near bottom before adding message
        const wasAtBottom = isNearBottom(150);

        // Remove "no messages" placeholder if present
        const noMessages = list.querySelector(".no-messages");
        if (noMessages) noMessages.remove();

        // Determine if this message should be compacted
        const compactEnabled = AppState.messagingSettings?.compact_messages_enabled ?? (localStorage.getItem('plexichat-compact-messages-enabled') !== 'false');
        const channelMessages = AppState.messages[channelId] || [];
        let shouldCompact = false;
        
        if (compactEnabled && channelMessages.length > 1) {
          const prev = channelMessages[channelMessages.length - 2];
          const timeDiff = Math.abs(new Date(data.created_at) - new Date(prev.created_at));
          const COMPACT_THRESHOLD = 5 * 60 * 1000;
          if (String(data.author_id) === String(prev.author_id) && timeDiff < COMPACT_THRESHOLD && !data.reply_to_id) {
            shouldCompact = true;
          }
        }

        const msgEl = document.createElement("div");
        msgEl.innerHTML = createMessageHTML(data, shouldCompact);
        const messageDiv = msgEl.firstElementChild;
        setupMessageEventHandlers(messageDiv, data);
        list.appendChild(messageDiv);

        // Load avatar for the new message
        const avatarEl = messageDiv.querySelector('.message-avatar');
        if (avatarEl && typeof loadAvatarByUserId === 'function') {
          loadAvatarByUserId(avatarEl, data.author_id);
        }

        // Always scroll to bottom if user sent the message, or if they were near bottom
        // Check both author_id match AND the _isOwnMessage flag for immediate sends
        const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
        const isOwnMessage =
          String(data.author_id) === myId ||
          data._isOwnMessage;
        
        if (wasAtBottom || isOwnMessage) {
          scrollToBottom(true);
          // Mark as read if user is at the bottom (viewing new messages)
          if (!isOwnMessage) {
            // Small delay to ensure message is actually seen by the user in the viewport
            setTimeout(() => {
              PlexiAPI.acknowledgeMessages(channelId, data.id).catch(() => {});
            }, 100);
          }
        } else {
          // User is scrolled up, show indicator
          incrementUnreadBelow();
        }
      }
    } else {
      // Increment unread count if not our own message and not looking at the channel
      const isOwn =
        String(data.author_id) === String(AppState.currentUser?.id) ||
        data._isOwnMessage;
      if (!isOwn) {
        AppState.unreadCounts[channelId] =
          (AppState.unreadCounts[channelId] || 0) + 1;
        if (typeof updateUnreadUI === "function") updateUnreadUI();
      }
    }

    cacheMessages(channelId, [data]);
  }

  // Clear typing indicator for the message author
  if (AppState.typingUsers[channelId]?.[data.author_id]) {
    const entry = AppState.typingUsers[channelId][data.author_id];
    if (entry.timeoutId) clearTimeout(entry.timeoutId);
    delete AppState.typingUsers[channelId][data.author_id];
    updateTypingIndicator();
  }
}

function handleMessageUpdate(data) {
  const channelId = data.channel_id;
  if (!AppState.messages[channelId]) return;

  const index = AppState.messages[channelId].findIndex(
    (m) => String(m.id) === String(data.id)
  );
  if (index !== -1) {
    const existing = AppState.messages[channelId][index];
    
    // Ensure read_count and delivery_count only increase
    const read_count = Math.max(existing.read_count || 0, data.read_count || 0);
    const delivery_count = Math.max(existing.delivery_count || 0, data.delivery_count || 0);
    
    AppState.messages[channelId][index] = {
      ...existing,
      ...data,
      read_count,
      delivery_count,
      // Preserve read_by if existing has more items
      read_by: (data.read_by && data.read_by.length >= (existing.read_by || []).length) 
               ? data.read_by : existing.read_by
    };

    if (currentChannelId && String(currentChannelId) === String(channelId)) {
      const el = document.querySelector(`[data-message-id="${data.id}"]`);
      if (el) {
        const newEl = document.createElement("div");
        
        // Determine if this message should be compacted
        let shouldCompact = false;
        if (index > 0) {
          const prev = AppState.messages[channelId][index - 1];
          const timeDiff = Math.abs(new Date(data.created_at) - new Date(prev.created_at));
          const COMPACT_THRESHOLD = 5 * 60 * 1000;
          // IMPORTANT: Only compact if same author, recent time, AND not a reply
          if (String(data.author_id) === String(prev.author_id) && 
              timeDiff < COMPACT_THRESHOLD && 
              !data.reply_to_id) {
            shouldCompact = true;
          }
        }

        newEl.innerHTML = createMessageHTML(
          AppState.messages[channelId][index],
          shouldCompact
        );
        const messageDiv = newEl.firstElementChild;
        setupMessageEventHandlers(
          messageDiv,
          AppState.messages[channelId][index]
        );
        el.replaceWith(messageDiv);
      }
    }
  }
}

function handleMessageDelete(data) {
  const channelId = data.channel_id;
  if (!AppState.messages[channelId]) return;

  AppState.messages[channelId] = AppState.messages[channelId].filter(
    (m) => String(m.id) !== String(data.id)
  );

  const currentChannelId = AppState.currentChannel?.id;
  if (currentChannelId && String(currentChannelId) === String(channelId)) {
    document.querySelector(`[data-message-id="${data.id}"]`)?.remove();
  }
}

function handleMessageAck(data) {
  const { channel_id, user_id, message_id } = data;
  if (!AppState.messages[channel_id]) return;

  // Don't process our own ACKs for icon updates
  const myId = String(AppState.currentUser?.id || AppState.currentUser?.user_id || "");
  if (String(user_id) === myId) return;

  // Respect user preference for read receipts
  if (AppState.messagingSettings && AppState.messagingSettings.read_receipts_enabled === false) return;

  AppState.messages[channel_id].forEach((m) => {
    // If message is older or equal to acknowledged message_id and we are the author
    if (
      m.id && message_id &&
      BigInt(m.id) <= BigInt(message_id) &&
      String(m.author_id) === String(AppState.currentUser?.id)
    ) {
      if (!m.read_by) m.read_by = [];
      
      const username = data.username || "Someone";
      if (!m.read_by.includes(username)) {
        m.read_by.push(username);
        // Ensure read_count only increases
        m.read_count = Math.max(m.read_count || 0, m.read_by.length);
      }

      const el = document.querySelector(
        `[data-message-id="${m.id}"] .status-icon`
      );
      if (el) {
        el.className = "status-icon read";
        el.textContent = "✓✓";
        const readers = m.read_by.join(', ');
        el.title = readers ? `Read by: ${readers}` : 'Read by others';
      }
    }
  });
}

function handleReactionAdd(data) {
  const channelId = data.channel_id;
  if (!AppState.messages[channelId]) return;

  const message = AppState.messages[channelId].find(
    (m) => m.id === data.message_id
  );
  if (!message) return;

  if (!message.reactions) message.reactions = [];

  const existing = message.reactions.find((r) => r.emoji === data.emoji);
  if (existing) {
    existing.count++;
    if (data.user_id === AppState.currentUser?.id) existing.me = true;
  } else {
    message.reactions.push({
      emoji: data.emoji,
      count: 1,
      me: data.user_id === AppState.currentUser?.id,
    });
  }

  if (AppState.currentChannel?.id === channelId) {
    const el = document.querySelector(`[data-message-id="${data.message_id}"]`);
    if (el) {
      const newEl = document.createElement("div");
      newEl.innerHTML = createMessageHTML(message);
      const messageDiv = newEl.firstElementChild;
      setupMessageEventHandlers(messageDiv, message);
      el.replaceWith(messageDiv);
    }
  }
}

function handleReactionRemove(data) {
  const channelId = data.channel_id;
  if (!AppState.messages[channelId]) return;

  const message = AppState.messages[channelId].find(
    (m) => m.id === data.message_id
  );
  if (!message || !message.reactions) return;

  const existing = message.reactions.find((r) => r.emoji === data.emoji);
  if (existing) {
    existing.count--;
    if (data.user_id === AppState.currentUser?.id) existing.me = false;
    if (existing.count <= 0) {
      message.reactions = message.reactions.filter(
        (r) => r.emoji !== data.emoji
      );
    }
  }

  if (AppState.currentChannel?.id === channelId) {
    const el = document.querySelector(`[data-message-id="${data.message_id}"]`);
    if (el) {
      const newEl = document.createElement("div");
      newEl.innerHTML = createMessageHTML(message);
      const messageDiv = newEl.firstElementChild;
      setupMessageEventHandlers(messageDiv, message);
      el.replaceWith(messageDiv);
    }
  }
}

function handleTypingStart(data) {
  // Ignore if not in the current channel (compare as strings to handle type mismatch)
  if (String(data.channel_id) !== String(AppState.currentChannel?.id)) return;
  // IMPORTANT: Never show typing indicator for yourself
  if (String(data.user_id) === String(AppState.currentUser?.id)) return;

  if (!AppState.typingUsers[data.channel_id]) {
    AppState.typingUsers[data.channel_id] = {};
  }

  // Clear any existing timeout for this user
  const existingEntry = AppState.typingUsers[data.channel_id][data.user_id];
  if (existingEntry?.timeoutId) {
    clearTimeout(existingEntry.timeoutId);
  }

  // Set timeout to clear typing indicator after 7 seconds
  // Timeout hierarchy: Client throttle (3s) < Server expiry (6s) < UI timeout (7s)
  const timeoutId = setTimeout(() => {
    if (AppState.typingUsers[data.channel_id]?.[data.user_id]) {
      delete AppState.typingUsers[data.channel_id][data.user_id];
      updateTypingIndicator();
    }
  }, 7000);

  AppState.typingUsers[data.channel_id][data.user_id] = {
    username: data.username || "Someone",
    timestamp: Date.now(),
    timeoutId: timeoutId,
  };

  updateTypingIndicator();
}

/**
 * Handle typing stop event - user stopped typing
 */
function handleTypingStop(data) {
  const channelId = data.channel_id;
  const userId = data.user_id;
  
  if (AppState.typingUsers[channelId]?.[userId]) {
    // Clear the timeout
    if (AppState.typingUsers[channelId][userId].timeoutId) {
      clearTimeout(AppState.typingUsers[channelId][userId].timeoutId);
    }
    delete AppState.typingUsers[channelId][userId];
    
    // Only update UI if this is the current channel
    if (String(channelId) === String(AppState.currentChannel?.id)) {
      updateTypingIndicator();
    }
  }
}

function updateTypingIndicator() {
  let indicator = document.querySelector(".typing-indicator");
  const channelId = AppState.currentChannel?.id;
  const typingUsers = channelId
    ? Object.values(AppState.typingUsers[channelId] || {})
    : [];

  if (typingUsers.length === 0) {
    indicator?.remove();
    return;
  }

  if (!indicator) {
    indicator = document.createElement("div");
    indicator.className = "typing-indicator";
    const inputContainer = document.getElementById("message-input-container");
    inputContainer?.parentNode?.insertBefore(indicator, inputContainer);
  }

  const names = typingUsers.map((u) => u.username);
  let text = "";
  if (names.length === 1) {
    text = `${names[0]} is typing`;
  } else if (names.length === 2) {
    text = `${names[0]} and ${names[1]} are typing`;
  } else {
    text = `${names.length} people are typing`;
  }

  indicator.innerHTML = `
        <div class="typing-dots"><span></span><span></span><span></span></div>
        <span>${text}</span>
    `;
}

let typingTimeout = null;
let lastTypingSent = 0;
let lastTypingChannelId = null;
const TYPING_THROTTLE_MS = 3000; // Send typing every 3 seconds (Timeout hierarchy: Client throttle (3s) < Server expiry (6s) < UI timeout (7s))

/**
 * Send typing indicator via WebSocket
 * Uses throttling to prevent spam while ensuring continuous typing is visible
 */
function sendTypingIndicator() {
  if (!AppState.currentChannel) return;
  // Don't send typing for personal notes (local only)
  if (AppState.currentChannel.channel_type === "notes") return;
  // Don't send typing for voice/stage channels
  if (AppState.currentChannel.channel_type === "voice" || AppState.currentChannel.channel_type === "stage") return;

  const now = Date.now();
  const channelId = AppState.currentChannel.id;
  
  // If we switched channels, send stop for old channel and reset throttle
  if (lastTypingChannelId && lastTypingChannelId !== channelId) {
    if (WebSocketManager.isConnected()) {
      WebSocketManager.sendTypingStop(lastTypingChannelId);
    }
    lastTypingSent = 0; // Reset throttle for new channel
  }
  
  lastTypingChannelId = channelId;
  
  // Strict throttle: only send if enough time has passed since last send
  if (now - lastTypingSent < TYPING_THROTTLE_MS) return;

  lastTypingSent = now;
  
  // Send via WebSocket (preferred) or fall back to REST
  if (WebSocketManager.isConnected()) {
    WebSocketManager.sendTypingStart(channelId);
  } else {
    PlexiAPI.triggerTyping(channelId).catch(() => {
      // Silently ignore typing indicator failures
    });
  }

  // Clear any existing timeout
  if (typingTimeout) clearTimeout(typingTimeout);

  // Reset the throttle after the interval
  typingTimeout = setTimeout(() => {
    typingTimeout = null;
  }, TYPING_THROTTLE_MS);
}

/**
 * Stop typing indicator - called when user clears input or sends message
 */
function stopTypingIndicator() {
  if (!lastTypingChannelId) return;
  
  if (WebSocketManager.isConnected()) {
    WebSocketManager.sendTypingStop(lastTypingChannelId);
  }
  
  // Reset state
  lastTypingSent = 0;
  lastTypingChannelId = null;
  if (typingTimeout) {
    clearTimeout(typingTimeout);
    typingTimeout = null;
  }
}

/**
 * Clear typing state for a channel (called on channel switch)
 * @param {string|number} channelId - Channel ID to clear typing for
 */
function clearTypingStateForChannel(channelId) {
  if (!channelId) return;
  
  const channelTyping = AppState.typingUsers[channelId];
  if (channelTyping) {
    // Clear all timeouts for this channel
    Object.values(channelTyping).forEach(entry => {
      if (entry.timeoutId) clearTimeout(entry.timeoutId);
    });
    delete AppState.typingUsers[channelId];
  }
}

/**
 * Clear all typing state (called on server switch or disconnect)
 */
function clearAllTypingState() {
  Object.keys(AppState.typingUsers).forEach(channelId => {
    clearTypingStateForChannel(channelId);
  });
  AppState.typingUsers = {};
  
  // Also stop our own typing
  stopTypingIndicator();
}

// ==================== File Preview Functions ====================

/**
 * Fetch and display text file preview
 */
async function fetchTextPreview(elementId, url) {
  const element = document.getElementById(elementId);
  if (!element) return;

  try {
    const response = await fetch(url, {
      headers: {
        Authorization: PlexiAPI.token ? `Bearer ${PlexiAPI.token}` : "",
      },
    });

    if (!response.ok) {
      element.innerHTML =
        '<code class="text-preview-error">Failed to load preview</code>';
      return;
    }

    const text = await response.text();
    // Limit preview to first 50 lines or 5000 characters
    const lines = text.split("\n");
    const previewLines = lines.slice(0, 50);
    let preview = previewLines.join("\n");

    if (preview.length > 5000) {
      preview = preview.substring(0, 5000) + "\n... (truncated)";
    } else if (lines.length > 50) {
      preview += "\n... (" + (lines.length - 50) + " more lines)";
    }

    element.innerHTML = "<code>" + escapeHtml(preview) + "</code>";
  } catch (error) {
    element.innerHTML =
      '<code class="text-preview-error">Failed to load preview</code>';
  }
}

/**
 * Open PDF preview modal
 */
function openPdfPreview(url, filename) {
  let modal = document.getElementById("pdf-preview-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "pdf-preview-modal";
    modal.className = "modal";
    modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large">
                <div class="modal-header">
                    <h2 id="pdf-preview-title">PDF Preview</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="pdf-preview-body">
                    <iframe id="pdf-preview-iframe" src="about:blank" title="PDF Preview" frameborder="0"></iframe>
                </div>
                <div class="modal-actions">
                    <a id="pdf-download-btn" href="" download="" class="btn btn-primary">
                        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                        Download
                    </a>
                    <button class="btn btn-secondary" data-close>Close</button>
                </div>
            </div>
        `;
    document.body.appendChild(modal);

    const closeModal = () => {
      modal.classList.add("hidden");
      const iframe = document.getElementById("pdf-preview-iframe");
      if (iframe._oldUrl) {
        URL.revokeObjectURL(iframe._oldUrl);
        iframe._oldUrl = null;
      }
      iframe.src = "about:blank";
    };

    modal
      .querySelector(".modal-overlay")
      .addEventListener("click", closeModal);
    modal.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", closeModal);
    });
  }

  // Set the PDF source and download link
  document.getElementById("pdf-preview-title").textContent =
    filename || "PDF Preview";
  
  const iframe = document.getElementById("pdf-preview-iframe");
  iframe.src = "about:blank"; // Reset while loading
  
  // Ensure URL is absolute or has correct API prefix
  let resolvedUrl = url;
  if (url.startsWith('/media/')) {
    resolvedUrl = PlexiAPI.baseUrl.replace(/\/api\/v1$/, '') + '/api/v1' + url;
  } else if (url.startsWith('/api/v1/media/')) {
    resolvedUrl = PlexiAPI.baseUrl.replace(/\/api\/v1$/, '') + url;
  }
  
  // Use fetch with Authorization header and credentials to load the PDF
  fetch(resolvedUrl, {
    headers: {
      'Authorization': PlexiAPI.token ? `Bearer ${PlexiAPI.token}` : ''
    },
    credentials: 'include'
  })
  .then(response => {
    if (!response.ok) {
      if (response.status === 401) throw new Error('Authentication required');
      if (response.status === 403) throw new Error('Access denied');
      throw new Error('Failed to load PDF');
    }
    return response.blob();
  })
  .then(blob => {
    const blobUrl = URL.createObjectURL(blob);
    iframe.src = blobUrl;
    
    const downloadBtn = document.getElementById("pdf-download-btn");
    downloadBtn.href = blobUrl;
    downloadBtn.download = filename || "document.pdf";
    
    // Store blobUrl on iframe for cleanup
    if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
    iframe._oldUrl = blobUrl;
  })
  .catch(err => {
    console.error('PDF Load error:', err);
    // Use srcdoc to show a helpful error message with a direct download fallback
    const downloadUrl = resolvedUrl + (resolvedUrl.includes('?') ? '&' : '?') + 'download=1';
    iframe.srcdoc = `
      <div style="color: #eaeaea; background: #1a1a2e; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; font-family: sans-serif; text-align: center; padding: 20px;">
        <svg viewBox="0 0 24 24" fill="#e94560" width="48" height="48" style="margin-bottom: 15px;"><path d="M13 14h-2V9h2v5zm0 4h-2v-2h2v2zm-12 3h22L12 2 1 21z"/></svg>
        <div style="font-size: 18px; font-weight: bold; margin-bottom: 10px;">Unable to preview PDF</div>
        <div style="font-size: 14px; opacity: 0.8; margin-bottom: 20px;">${err.message || 'The PDF could not be loaded for preview.'}</div>
        <a href="${downloadUrl}" target="_blank" style="background: #e94560; color: white; text-decoration: none; padding: 10px 20px; border-radius: 4px; font-weight: bold;">Download File Instead</a>
      </div>
    `;
    
    // Ensure download button still works with direct URL
    const downloadBtn = document.getElementById("pdf-download-btn");
    downloadBtn.href = downloadUrl;
  });

  modal.classList.remove("hidden");
}

// ==================== Content Reporting ====================

/**
 * Show the report message modal for reporting message text content
 */
function showReportMessageModal(message) {
  let modal = document.getElementById("report-message-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "report-message-modal";
    modal.className = "modal";
    modal.innerHTML = `
      <div class="modal-overlay"></div>
      <div class="modal-content">
        <div class="modal-header">
          <h2>Report Message</h2>
          <button class="close-btn" data-close>&times;</button>
        </div>
        <div class="modal-body">
          <p style="color: var(--text-muted); margin-bottom: 16px;">
            Report this message for violating community guidelines.
            Reports are reviewed by moderators.
          </p>
          <div class="report-message-preview" style="margin-bottom: 16px; padding: 12px; background: var(--bg-tertiary); border-radius: 8px; border-left: 3px solid var(--accent);">
            <div class="report-preview-author" style="font-weight: 600; margin-bottom: 4px;"></div>
            <div class="report-preview-content" style="color: var(--text-secondary); font-size: 14px; word-break: break-word;"></div>
          </div>
          <div class="form-group">
            <label for="report-msg-category">Category</label>
            <select id="report-msg-category" class="form-input">
              <option value="harassment">Harassment</option>
              <option value="hate_speech">Hate Speech</option>
              <option value="threats">Threats</option>
              <option value="spam">Spam</option>
              <option value="inappropriate">Inappropriate Content</option>
              <option value="illegal">Illegal Content</option>
              <option value="impersonation">Impersonation</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div class="form-group">
            <label for="report-msg-reason">Reason</label>
            <input type="text" id="report-msg-reason" class="form-input" placeholder="Brief reason for report" maxlength="500">
          </div>
          <div class="form-group">
            <label for="report-msg-details">Additional Details (optional)</label>
            <textarea id="report-msg-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea>
          </div>
        </div>
        <div class="modal-actions">
          <button class="btn btn-secondary" data-close>Cancel</button>
          <button class="btn btn-danger" id="submit-msg-report-btn">Submit Report</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => modal.classList.add("hidden"));
    });
  }

  // Populate message preview
  const authorEl = modal.querySelector(".report-preview-author");
  const contentEl = modal.querySelector(".report-preview-content");
  authorEl.textContent = message.author?.username || `User ${String(message.author_id).slice(-4)}`;
  contentEl.textContent = message.content ? (message.content.length > 200 ? message.content.slice(0, 200) + "..." : message.content) : "(No text content)";

  // Store message data
  modal.dataset.messageId = message.id;
  modal.dataset.channelId = AppState.currentChannel?.id || "";
  modal.dataset.serverId = AppState.currentServer?.id || "";
  modal.dataset.authorId = message.author_id;

  // Reset form
  document.getElementById("report-msg-category").value = "harassment";
  document.getElementById("report-msg-reason").value = "";
  document.getElementById("report-msg-details").value = "";

  // Setup submit handler
  const submitBtn = document.getElementById("submit-msg-report-btn");
  submitBtn.onclick = () => submitMessageReport(modal);

  modal.classList.remove("hidden");
}

/**
 * Submit a message report
 */
async function submitMessageReport(modal) {
  const messageId = modal.dataset.messageId;
  const channelId = modal.dataset.channelId;
  const serverId = modal.dataset.serverId || null;
  const category = document.getElementById("report-msg-category").value;
  const reason = document.getElementById("report-msg-reason").value.trim();
  const details = document.getElementById("report-msg-details").value.trim();

  if (!reason) {
    showToast("Please provide a reason for the report", "error");
    return;
  }

  const submitBtn = document.getElementById("submit-msg-report-btn");
  submitBtn.disabled = true;
  submitBtn.textContent = "Submitting...";

  try {
    const result = await PlexiAPI.reportMessage(
      messageId,
      channelId,
      reason,
      category,
      details || null,
      serverId
    );

    if (result.error) {
      showToast("Failed to submit report: " + result.error.message, "error");
    } else {
      showToast("Report submitted successfully. Thank you for helping keep the community safe.", "success");
      modal.classList.add("hidden");
    }
  } catch (error) {
    showToast("Failed to submit report", "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Submit Report";
  }
}

/**
 * Show the report content modal for a message with attachments
 */
function showReportContentModal(message, preselectedAttachmentIndex = null) {
  let modal = document.getElementById("report-content-modal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "report-content-modal";
    modal.className = "modal";
    modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Report Content</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="modal-body">
                    <p style="color: var(--text-muted); margin-bottom: 16px;">
                        Report this content for violating community guidelines. 
                        Reports are reviewed by moderators.
                    </p>
                    <div id="report-image-preview" style="margin-bottom: 16px; display: none;">
                        <img id="report-preview-img" style="max-width: 200px; max-height: 150px; border-radius: 8px; border: 1px solid var(--border-color);">
                    </div>
                    <div class="form-group">
                        <label for="report-attachment">Attachment</label>
                        <select id="report-attachment" class="form-input">
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="report-reason">Reason</label>
                        <select id="report-reason" class="form-input">
                            <option value="inappropriate">Inappropriate Content</option>
                            <option value="harassment">Harassment</option>
                            <option value="spam">Spam</option>
                            <option value="illegal">Illegal Content</option>
                            <option value="malware">Malware/Virus</option>
                            <option value="csam">Child Safety Concern</option>
                            <option value="other">Other</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="report-details">Additional Details (optional)</label>
                        <textarea id="report-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea>
                    </div>
                    <div class="form-group" style="margin-top: 16px; padding: 12px; background: var(--bg-secondary); border-radius: 8px;">
                        <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
                            <input type="checkbox" id="report-block-uploader" style="width: 18px; height: 18px;">
                            <span>Request to block uploader from future uploads</span>
                        </label>
                        <p style="color: var(--text-muted); font-size: 12px; margin-top: 4px; margin-left: 26px;">
                            Moderators will review this request. Use for repeat offenders.
                        </p>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close>Cancel</button>
                    <button class="btn btn-danger" id="submit-report-btn">Submit Report</button>
                </div>
            </div>
        `;
    document.body.appendChild(modal);

    modal
      .querySelector(".modal-overlay")
      .addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => modal.classList.add("hidden"));
    });

    // Update preview when attachment selection changes
    document.getElementById("report-attachment").addEventListener("change", (e) => {
      updateReportPreview(modal);
    });
  }

  // Populate attachments dropdown
  const attachmentSelect = document.getElementById("report-attachment");
  attachmentSelect.innerHTML = message.attachments
    .map(
      (att, i) =>
        `<option value="${i}" data-hash="${att.hash || att.checksum || ""}" data-url="${att.url || ""}">${
          att.filename || "Attachment " + (i + 1)
        }</option>`
    )
    .join("");

  // Preselect attachment if specified
  if (preselectedAttachmentIndex !== null) {
    attachmentSelect.value = preselectedAttachmentIndex;
  }

  // Store message data for submission
  modal.dataset.messageId = message.id;
  modal.dataset.authorId = message.author_id;
  modal.dataset.attachments = JSON.stringify(message.attachments);

  // Reset form
  document.getElementById("report-reason").value = "inappropriate";
  document.getElementById("report-details").value = "";
  document.getElementById("report-block-uploader").checked = false;

  // Update preview
  updateReportPreview(modal);

  // Setup submit handler
  const submitBtn = document.getElementById("submit-report-btn");
  submitBtn.onclick = () => submitContentReport(modal, message);

  modal.classList.remove("hidden");
}

/**
 * Update the image preview in the report modal
 */
function updateReportPreview(modal) {
  const attachmentSelect = document.getElementById("report-attachment");
  const previewContainer = document.getElementById("report-image-preview");
  const previewImg = document.getElementById("report-preview-img");
  
  const selectedOption = attachmentSelect.options[attachmentSelect.selectedIndex];
  const url = selectedOption?.dataset?.url;
  
  if (url && isImageUrl(url)) {
    previewImg.src = url;
    previewContainer.style.display = "block";
  } else {
    previewContainer.style.display = "none";
  }
}

/**
 * Check if URL is an image
 */
function isImageUrl(url) {
  if (!url) return false;
  const imageExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'];
  const lowerUrl = url.toLowerCase();
  return imageExts.some(ext => lowerUrl.includes(ext));
}

/**
 * Show report modal for a specific image attachment
 */
function showReportImageModal(message, attachmentIndex) {
  showReportContentModal(message, attachmentIndex);
}

/**
 * Submit a content report
 */
async function submitContentReport(modal, message) {
  const attachmentIndex = parseInt(
    document.getElementById("report-attachment").value
  );
  const reason = document.getElementById("report-reason").value;
  const details = document.getElementById("report-details").value.trim();
  const blockUploader = document.getElementById("report-block-uploader").checked;

  const attachments = JSON.parse(modal.dataset.attachments);
  const attachment = attachments[attachmentIndex];

  if (!attachment) {
    showToast("Please select an attachment to report", "error");
    return;
  }

  // Get hash - try multiple fields
  let hashValue = attachment.hash || attachment.checksum;

  if (!hashValue) {
    // If no hash stored, report by URL - we use a placeholder and server looks it up
    hashValue = "URL_REPORT";
  }

  const submitBtn = document.getElementById("submit-report-btn");
  submitBtn.disabled = true;
  submitBtn.textContent = "Submitting...";

  try {
    const result = await PlexiAPI.reportContentHash(
      hashValue,
      reason,
      details || null,
      {
        uploaderId: message.author_id,
        messageId: message.id,
        attachmentUrl: attachment.url,
        blockUploader: blockUploader
      }
    );

    if (result.error) {
      showToast("Failed to submit report: " + result.error.message, "error");
    } else {
      showToast("Report submitted successfully. Thank you for helping keep the community safe.", "success");
      modal.classList.add("hidden");
    }
  } catch (error) {
    showToast("Failed to submit report", "error");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Submit Report";
  }
}

/**
 * Show a list of users who have read a specific message
 */
function showReadersList(message) {
    if (!message || !message.read_by || message.read_by.length === 0) return;
    
    let modal = document.getElementById('readers-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'readers-modal';
        modal.className = 'modal readers-modal';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header">
                    <h2>Message Read By</h2>
                    <button class="close-btn" data-close>&times;</button>
                </div>
                <div class="readers-list" id="readers-list-content"></div>
            </div>
        `;
        document.body.appendChild(modal);
        
        modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
        modal.querySelector('[data-close]').addEventListener('click', () => modal.classList.add('hidden'));
    }
    
    const content = modal.querySelector('#readers-list-content');
    content.innerHTML = message.read_by.map(username => `
        <div class="reader-item">
            <div class="reader-avatar">
                <span class="avatar-initials">${escapeHtml(username.charAt(0).toUpperCase())}</span>
            </div>
            <span class="reader-name">${escapeHtml(username)}</span>
        </div>
    `).join('');
    
    modal.classList.remove('hidden');
}

