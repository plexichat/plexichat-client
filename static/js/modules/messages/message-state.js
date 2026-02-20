/**
 * Message State Module
 * Handles API calls, IndexDB caching, and real-time state updates.
 */

window.MessageState = window.MessageState || (function() {
    return {
        messagesFetchedAt: {},
        MESSAGES_CACHE_TTL_MS: 120000,

        setCacheTTL(ttlMs) {
            this.MESSAGES_CACHE_TTL_MS = ttlMs;
        },

        getAuthorPresence(authorId) {
            const authorIdStr = String(authorId);
            if (authorIdStr === String(AppState.currentUser?.id || AppState.currentUser?.user_id)) return "online";
            const rel = AppState.relationships?.find(r => String(r.user_id) === authorIdStr);
            if (rel?.presence?.status) return rel.presence.status;
            if (AppState.currentServer?.id) {
                const members = AppState.members?.[AppState.currentServer.id] || [];
                const member = members.find(m => String(m.user_id) === authorIdStr);
                if (member?.presence?.status) return member.presence.status;
            }
            return "offline";
        },

        async fetchMessages(channelId, limit = 50, before = null) {
            const cacheKey = `messages:${channelId}`;
            const now = Date.now();
            
            // Basic throttling
            if (!before && this.messagesFetchedAt[channelId] && (now - this.messagesFetchedAt[channelId] < 2000)) {
                return null;
            }
            
            try {
                const params = { limit };
                if (before) params.before = before;
                
                const response = await PlexiAPI.get(`/channels/${channelId}/messages`, params);
                if (!before) this.messagesFetchedAt[channelId] = now;
                return response;
            } catch (err) {
                console.error(`Fetch failed for ${channelId}:`, err);
                throw err;
            }
        }
    };
})();
