/**
 * PlexiChat Mentions System
 * Handles @mentions with autocomplete
 */

const MentionAutocomplete = {
    isVisible: false,
    selectedIndex: 0,
    matches: [],
    mentionStart: -1,
    
    /**
     * Get all mentionable users (server members, DM participants, and friends)
     */
    getMentionableUsers() {
        const usersMap = new Map();
        console.log('[getMentionableUsers] Context:', {
            serverId: AppState.currentServer?.id,
            channelId: AppState.currentChannel?.id,
            channelType: AppState.currentChannel?.channel_type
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
        if (AppState.currentServer?.id) {
            const members = AppState.members?.[AppState.currentServer.id] || [];
            console.log(`[getMentionableUsers] Server members found: ${members.length}`);
            for (const member of members) {
                addUser(member);
            }
        }
        
        // 2. If in a DM or Group DM, add participants
        if (AppState.currentChannel?.channel_type === 'dm' || AppState.currentChannel?.channel_type === 'group_dm') {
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
            const conv = AppState.conversations?.find(c => c.id === AppState.currentChannel.id);
            if (conv?.participants) {
                console.log(`[getMentionableUsers] Conversation participants found: ${conv.participants.length}`);
                for (const p of conv.participants) {
                    addUser(p);
                }
            }
        }
        
        // 3. Add friends ONLY if we are not in a specific context (Server or DM)
        const inServer = !!AppState.currentServer?.id;
        const inDM = AppState.currentChannel?.channel_type === 'dm' || AppState.currentChannel?.channel_type === 'group_dm';
        
        console.log(`[getMentionableUsers] inServer: ${inServer}, inDM: ${inDM}`);

        if (!inServer && !inDM && AppState.relationships) {
            const friends = AppState.relationships.filter(r => r.status === 'friend');
            console.log(`[getMentionableUsers] Adding friends (not in specific context): ${friends.length}`);
            for (const rel of friends) {
                addUser({
                    id: rel.user_id,
                    username: rel.username,
                    avatar_url: rel.avatar_url
                });
            }
        }
        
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
            document.body.appendChild(dropdown);
        }
        
        // Position near input
        const inputRect = input.getBoundingClientRect();
        dropdown.style.left = `${inputRect.left}px`;
        dropdown.style.bottom = `${window.innerHeight - inputRect.top + 8}px`;
        dropdown.style.width = `${Math.min(300, inputRect.width)}px`;
        
        this.render();
        dropdown.classList.remove('hidden');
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
            dropdown.innerHTML = '<div class="mention-empty">No users found</div>';
            return;
        }
        
        dropdown.innerHTML = this.matches.map((user, i) => {
            const avatarUrl = getAuthenticatedMediaUrl(user.avatar_url);
            const avatarStyle = user.avatar_url 
                ? `background-image: url(${avatarUrl}); background-size: cover;`
                : `background: ${getAvatarColor(user.id)};`;
            
            return `
                <div class="mention-item ${i === this.selectedIndex ? 'selected' : ''}" 
                     data-index="${i}" data-user-id="${user.id}" data-username="${escapeHtml(user.username)}">
                    <div class="mention-avatar" style="${avatarStyle}"></div>
                    <span class="mention-username">${escapeHtml(user.username)}</span>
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
        
        const value = input.value;
        const beforeMention = value.substring(0, this.mentionStart);
        const afterCursor = value.substring(input.selectionStart);
        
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
        return;
    }
    
    // Get the query after @
    const query = value.substring(atPos + 1, cursorPos);
    console.log(`[handleMentionInput] Detected '@' at ${atPos}, query: '${query}'`);
    
    // Don't show if query contains space
    if (query.includes(' ')) {
        console.log('[handleMentionInput] Query contains space, hiding');
        MentionAutocomplete.hide();
        return;
    }
    
    MentionAutocomplete.mentionStart = atPos;
    const matches = MentionAutocomplete.search(query);
    console.log(`[handleMentionInput] Search results for '${query}': ${matches.length} matches`);
    
    if (matches.length > 0) {
        MentionAutocomplete.show(input, matches);
    } else {
        MentionAutocomplete.hide();
    }
}

/**
 * Render mentions in message content
 * Converts <@user_id> or <@!user_id> to styled mention spans
 */
function renderMentions(content) {
    if (!content) return content;
    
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
            return `<span class="mention role-mention" data-role-id="${roleId}">@${escapeHtml(displayName)}</span>`;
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
        
        return `<span class="mention ${isMe ? 'mention-me' : ''}" data-user-id="${userId}">@${escapeHtml(displayName)}</span>`;
    });
}
