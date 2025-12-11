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
     * Get all mentionable users (server members or DM participants)
     */
    getMentionableUsers() {
        const users = [];
        
        // If in a server, get members
        if (AppState.currentServer?.id) {
            const members = AppState.members?.[AppState.currentServer.id] || [];
            for (const member of members) {
                users.push({
                    id: member.user_id || member.id,
                    username: member.username || member.display_name,
                    avatar_url: member.avatar_url
                });
            }
        }
        
        // If in a DM, add the other participant
        if (AppState.currentChannel?.channel_type === 'dm' || AppState.currentChannel?.type === 1) {
            const conv = AppState.conversations?.find(c => c.id === AppState.currentChannel.id);
            if (conv?.participants) {
                for (const p of conv.participants) {
                    if (p.id !== AppState.currentUser?.id) {
                        users.push({
                            id: p.id,
                            username: p.username,
                            avatar_url: p.avatar_url
                        });
                    }
                }
            }
        }
        
        // Add friends as fallback
        if (users.length === 0 && AppState.relationships) {
            for (const rel of AppState.relationships) {
                if (rel.type === 1) { // Friend
                    users.push({
                        id: rel.user_id,
                        username: rel.username,
                        avatar_url: rel.avatar_url
                    });
                }
            }
        }
        
        return users;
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
        MentionAutocomplete.hide();
        return;
    }
    
    // Get the query after @
    const query = value.substring(atPos + 1, cursorPos);
    
    // Don't show for empty query or if query contains space
    if (query.includes(' ')) {
        MentionAutocomplete.hide();
        return;
    }
    
    MentionAutocomplete.mentionStart = atPos;
    const matches = MentionAutocomplete.search(query);
    
    if (matches.length > 0) {
        MentionAutocomplete.show(input, matches);
    } else {
        MentionAutocomplete.hide();
    }
}

/**
 * Render mentions in message content
 * Converts <@user_id> to styled mention spans
 */
function renderMentions(content) {
    if (!content) return content;
    
    // Match <@user_id> pattern
    return content.replace(/&lt;@(\d+)&gt;/g, (match, userId) => {
        // Try to find username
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
