import { getAuthenticatedMediaUrl } from './ui/media.js';
// These must be the statically imported implementations, not the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl` globals
// installed by ui/index.js. A page script or DOM clobbering can overwrite those
// globals with identity functions; the dropdown below then interpolated a
// server-controlled avatar_url into `style="background-image: url("...")"`
// with a quote breakout (stored XSS), and mention display names were emitted
// raw. Importing the helpers keeps every sink safe regardless of global state.
import { escapeHtml, escapeAttribute, sanitizeUrl } from './ui/sanitize.js';
/**
 * Plexichat Mentions System
 * Handles @mentions with autocomplete
 */

var MentionAutocomplete = window.MentionAutocomplete || {
    isVisible: false,
    selectedIndex: 0,
    matches: [],
    mentionStart: -1,
    
    /**
     * Get all mentionable users (server members, DM participants, and friends)
     */
    getMentionableUsers() {
        const usersMap = new Map();
        const serverId = AppState.currentServer?.id;
        const channelId = AppState.currentChannel?.id;
        const channelType = AppState.currentChannel?.channel_type;

        console.log('[getMentionableUsers] Context:', {
            serverId,
            channelId,
            channelType
        });
        
        // Helper to add user to map (prevents duplicates)
        const addUser = (user) => {
            const id = String(user.id || user.user_id);
            if (!id || id === 'undefined' || usersMap.has(id)) return;
            
            usersMap.set(id, {
                id: id,
                username: user.username || user.display_name || `User ${id}`,
                avatar_url: user.avatar_url
            });
        };
        
        // 1. If in a server, get members
        if (serverId) {
            const members = AppState.members?.[serverId] || [];
            console.log(`[getMentionableUsers] Server members found: ${members.length}`);
            for (const member of members) {
                addUser(member);
            }
        }
        
        // 2. If in a DM or Group DM, add participants
        // Fallback: If channelType is 'text' but serverId is missing, treat as DM context
        const isDMContext = channelType === 'dm' || channelType === 'group_dm' || (!serverId && channelType === 'text');
        
        if (isDMContext && AppState.currentChannel) {
            // Check for recipient (DMs)
            if (AppState.currentChannel.recipient) {
                console.log('[getMentionableUsers] Adding DM recipient:', AppState.currentChannel.recipient);
                addUser(AppState.currentChannel.recipient);
            }

            // Check for participants directly in channel object
            if (AppState.currentChannel.participants) {
                console.log(`[getMentionableUsers] Channel participants found: ${AppState.currentChannel.participants.length}`);
                for (const p of AppState.currentChannel.participants) {
                    addUser(p);
                }
            }
            
            // Fallback to conversations if available
            const conv = AppState.conversations?.find(c => String(c.id) === String(channelId));
            if (conv?.participants) {
                console.log(`[getMentionableUsers] Conversation participants found: ${conv.participants.length}`);
                for (const p of conv.participants) {
                    addUser(p);
                }
            }
        }
        
        // 3. (REMOVED) Global friends suggestion removed to keep suggestions relevant to the chat
        
        // 4. Never mention yourself
        const currentUserId = String(AppState.currentUser?.id);
        if (currentUserId) {
            usersMap.delete(currentUserId);
        }
        
        const result = Array.from(usersMap.values());
        console.log(`[getMentionableUsers] Total mentionable users: ${result.length}`);
        return result;
    },
    
    /**
     * Search for users matching query
     */
    search(query) {
        const users = this.getMentionableUsers();
        const q = query.toLowerCase();
        
        return users.filter(u => 
            u.username?.toLowerCase().includes(q)
        ).slice(0, 8); // Limit to 8 results
    },
    
    /**
     * Show autocomplete dropdown
     */
    show(input, matches) {
        console.warn(`[MentionAutocomplete.show] Showing for ${matches.length} matches`);
        this.matches = matches;
        this.selectedIndex = 0;
        this.isVisible = true;
        
        let dropdown = document.getElementById('mention-autocomplete');
        if (!dropdown) {
            dropdown = document.createElement('div');
            dropdown.id = 'mention-autocomplete';
            dropdown.className = 'mention-autocomplete';
            dropdown.setAttribute('role', 'listbox');
            dropdown.setAttribute('aria-label', 'Mentions');
            document.body.appendChild(dropdown);
        }
        
        // Position near input
        const inputRect = input.getBoundingClientRect();
        const bottomOffset = window.innerHeight - inputRect.top + 8;
        
        dropdown.style.left = `${Math.max(8, inputRect.left)}px`;
        dropdown.style.bottom = `${bottomOffset}px`;
        dropdown.style.width = `${Math.min(300, inputRect.width)}px`;
        dropdown.style.display = 'block'; // Ensure it's not display: none
        
        this.render();
        dropdown.classList.remove('hidden');
        
        // Ensure it's within viewport bounds
        const dropdownRect = dropdown.getBoundingClientRect();
        if (dropdownRect.right > window.innerWidth) {
            dropdown.style.left = `${window.innerWidth - dropdownRect.width - 8}px`;
        }
    },
    
    /**
     * Hide autocomplete dropdown
     */
    hide() {
        this.isVisible = false;
        this.matches = [];
        this.selectedIndex = 0;
        this.mentionStart = -1;
        
        const dropdown = document.getElementById('mention-autocomplete');
        dropdown?.classList.add('hidden');
    },
    
    /**
     * Render the dropdown content
     */
    render() {
        const dropdown = document.getElementById('mention-autocomplete');
        if (!dropdown) return;
        
        if (this.matches.length === 0) {
            dropdown.innerHTML = '<div class="mention-empty" role="status">No users found</div>';
            return;
        }
        
        const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? ''));

        dropdown.innerHTML = this.matches.map((user, i) => {
            const rawAvatarUrl = getAuthenticatedMediaUrl(user.avatar_url);
            const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
            const safeUrl = typeof sanitizeUrl === 'function' ? sanitizeUrl : (typeof window.sanitizeUrl === 'function' ? window.sanitizeUrl : (v) => String(v ?? ''));
            const sanitizedAvatar = rawAvatarUrl ? safeUrl(rawAvatarUrl, ['http:', 'https:', 'blob:']) : '';
            const safeAvatarUrl = sanitizedAvatar && /^(https?:|blob:)/i.test(sanitizedAvatar) ? escAttr(sanitizedAvatar) : '';
            const avatarStyle = user.avatar_url && safeAvatarUrl
                ? `background-image: url("${safeAvatarUrl}"); background-size: cover;`
                : `background: ${getAvatarColor(user.id)};`;
            
            return `
                <div class="mention-item ${i === this.selectedIndex ? 'selected' : ''}" 
                     role="option"
                     aria-selected="${i === this.selectedIndex ? 'true' : 'false'}"
                     data-index="${i}" data-user-id="${escAttr(String(user.id ?? ''))}" data-username="${escAttr(String(user.username ?? ''))}">
                    <div class="mention-avatar" style="${escAttr(avatarStyle)}"></div>
                    <span class="mention-username">${escHtml(user.username)}</span>
                </div>
            `;
        }).join('');
        
        // Add click handlers
        dropdown.querySelectorAll('.mention-item').forEach(item => {
            item.addEventListener('click', () => {
                this.selectedIndex = parseInt(item.dataset.index);
                const input = document.getElementById('message-input');
                if (input) this.confirmSelection(input);
            });
            
            item.addEventListener('mouseenter', () => {
                this.selectedIndex = parseInt(item.dataset.index);
                this.render();
            });
        });
    },
    
    /**
     * Select next item
     */
    selectNext() {
        if (this.matches.length === 0) return;
        this.selectedIndex = (this.selectedIndex + 1) % this.matches.length;
        this.render();
    },
    
    /**
     * Select previous item
     */
    selectPrev() {
        if (this.matches.length === 0) return;
        this.selectedIndex = (this.selectedIndex - 1 + this.matches.length) % this.matches.length;
        this.render();
    },
    
    /**
     * Check if there's a valid selection
     */
    hasSelection() {
        return this.matches.length > 0 && this.selectedIndex >= 0;
    },
    
    /**
     * Confirm the current selection
     */
    confirmSelection(input) {
        if (!this.hasSelection()) return;
        
        const user = this.matches[this.selectedIndex];
        if (!user) return;
        
        const value = input.value || '';
        // mentionStart is reset to -1 by hide(). A click that lands after the
        // dropdown closed (blur hides it) used to slice with substring(0, -1),
        // which drops the last typed character and appends the mention to the
        // end of the message instead of replacing the typed query.
        const mentionStart = this.mentionStart;
        if (!Number.isInteger(mentionStart) || mentionStart < 0 || mentionStart > value.length) return;

        const beforeMention = value.substring(0, mentionStart);
        const cursor = input.selectionStart == null ? value.length : Math.max(mentionStart, input.selectionStart);
        const afterCursor = value.substring(cursor);
        
        // Insert mention format: <@user_id>
        const mention = `<@${user.id}> `;
        input.value = beforeMention + mention + afterCursor;
        
        // Move cursor after mention
        const newPos = beforeMention.length + mention.length;
        input.setSelectionRange(newPos, newPos);
        input.focus();
        
        this.hide();
    }
};

/**
 * Handle input changes for mention detection
 */
let _mentionSearchTimer = null;
let _lastMentionQuery = null;

function handleMentionInput(input) {
    const value = input.value;
    const cursorPos = input.selectionStart;

    // Find @ before cursor
    let atPos = -1;
    for (let i = cursorPos - 1; i >= 0; i--) {
        if (value[i] === '@') {
            // Check if it's at start or after whitespace
            if (i === 0 || /\s/.test(value[i - 1])) {
                atPos = i;
                break;
            }
        }
        // Stop if we hit whitespace before finding @
        if (/\s/.test(value[i])) break;
    }

    if (atPos === -1) {
        // No log here to avoid noise on every keystroke
        MentionAutocomplete.hide();
        _lastMentionQuery = null;
        return;
    }

    // Get the query after @
    const query = value.substring(atPos + 1, cursorPos);

    // Don't show if query contains space
    if (query.includes(' ')) {
        MentionAutocomplete.hide();
        _lastMentionQuery = null;
        return;
    }

    // search() scans the loaded member list; coalesce bursts of keystrokes and
    // skip the work when the query has not changed.
    if (query === _lastMentionQuery) return;
    _lastMentionQuery = query;
    if (_mentionSearchTimer !== null) clearTimeout(_mentionSearchTimer);
    _mentionSearchTimer = setTimeout(() => {
        _mentionSearchTimer = null;
        MentionAutocomplete.mentionStart = atPos;
        const matches = MentionAutocomplete.search(query);
        if (matches.length > 0) {
            MentionAutocomplete.show(input, matches);
        } else {
            MentionAutocomplete.hide();
        }
    }, 60);
}
window.MentionAutocomplete = MentionAutocomplete;

/**
 * Render mentions in message content
 * Converts <@user_id> or <@!user_id> to styled mention spans
 */
function renderMentions(content) {
    if (!content) return content;

    const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? ''));
    
    // Match <@user_id>, <@!user_id>, <@&role_id> patterns
    // Supports both escaped (&lt;...&gt;) and unescaped (<...>) tags
    return content.replace(/(?:&lt;|<)@(!|&)?(\d+)(?:&gt;|>)/g, (match, prefix, id) => {
        // If prefix is '&', it's a role mention
        if (prefix === '&') {
            const roleId = id;
            let roleName = null;
            
            if (AppState.currentServer?.id) {
                const roles = AppState.roles?.[AppState.currentServer.id] || [];
                const role = roles.find(r => String(r.id) === roleId);
                if (role) roleName = role.name;
            }
            
            const displayName = roleName || `Role ${roleId}`;
            return `<span class="mention role-mention" data-role-id="${roleId}">@${escHtml(displayName)}</span>`;
        }

        // Otherwise it's a user mention (prefix is null or '!')
        const userId = id;
        let username = null;
        
        // Check current server members
        if (AppState.currentServer?.id) {
            const members = AppState.members?.[AppState.currentServer.id] || [];
            const member = members.find(m => String(m.user_id || m.id) === userId);
            if (member) username = member.username || member.display_name;
        }
        
        // Check relationships
        if (!username && AppState.relationships) {
            const rel = AppState.relationships.find(r => String(r.user_id) === userId);
            if (rel) username = rel.username;
        }
        
        // Check if it's current user
        if (!username && String(AppState.currentUser?.id) === userId) {
            username = AppState.currentUser.username;
        }
        
        const displayName = username || `User ${userId}`;
        const isMe = String(AppState.currentUser?.id) === userId;
        
        return `<span class="mention ${isMe ? 'mention-me' : ''}" data-user-id="${userId}">@${escHtml(displayName)}</span>`;
    });
}

window.handleMentionInput = handleMentionInput;
window.renderMentions = renderMentions;
