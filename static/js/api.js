/**
 * PlexiChat API Client - Frontend JavaScript
 */
const PlexiAPI = {
    baseUrl: '/api',

    async request(method, endpoint, data = null) {
        const options = {
            method,
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin'
        };
        if (data) options.body = JSON.stringify(data);
        
        try {
            const response = await fetch(this.baseUrl + endpoint, options);
            return await response.json();
        } catch (error) {
            return { error: { code: 0, message: error.message } };
        }
    },

    // Auth
    async register(username, email, password) {
        return this.request('POST', '/auth/register', { username, email, password });
    },

    async login(username, password) {
        return this.request('POST', '/auth/login', { username, password });
    },

    async verify2FA(challengeToken, code) {
        return this.request('POST', '/auth/2fa', { challenge_token: challengeToken, code });
    },

    async logout() {
        return this.request('POST', '/auth/logout');
    },

    // Users
    async getMe() {
        return this.request('GET', '/users/@me');
    },

    async updateMe(data) {
        return this.request('PATCH', '/users/@me', data);
    },

    async getUser(userId) {
        return this.request('GET', `/users/${userId}`);
    },

    async updatePresence(status, customStatus = null, customEmoji = null) {
        const data = { status };
        if (customStatus) data.custom_status = customStatus;
        if (customEmoji) data.custom_emoji = customEmoji;
        return this.request('PUT', '/users/@me/presence', data);
    },

    async getPresence(userId) {
        return this.request('GET', `/users/${userId}/presence`);
    },

    // Servers
    async getServers() {
        return this.request('GET', '/servers');
    },

    async createServer(name, description = null, iconUrl = null) {
        const data = { name };
        if (description) data.description = description;
        if (iconUrl) data.icon_url = iconUrl;
        return this.request('POST', '/servers', data);
    },

    async getServer(serverId) {
        return this.request('GET', `/servers/${serverId}`);
    },

    async updateServer(serverId, data) {
        return this.request('PATCH', `/servers/${serverId}`, data);
    },

    async deleteServer(serverId) {
        return this.request('DELETE', `/servers/${serverId}`);
    },

    async getServerChannels(serverId) {
        return this.request('GET', `/servers/${serverId}/channels`);
    },

    // Channels
    async getChannel(channelId) {
        return this.request('GET', `/channels/${channelId}`);
    },

    async updateChannel(channelId, data) {
        return this.request('PATCH', `/channels/${channelId}`, data);
    },

    async deleteChannel(channelId) {
        return this.request('DELETE', `/channels/${channelId}`);
    },

    // Messages
    async getMessages(channelId, limit = 50, before = null, after = null) {
        let url = `/channels/${channelId}/messages?limit=${limit}`;
        if (before) url += `&before=${before}`;
        if (after) url += `&after=${after}`;
        return this.request('GET', url);
    },

    async sendMessage(channelId, content, replyToId = null, attachments = null) {
        const data = {};
        if (content) data.content = content;
        if (replyToId) data.reply_to_id = replyToId;
        if (attachments) data.attachments = attachments;
        return this.request('POST', `/channels/${channelId}/messages`, data);
    },

    async editMessage(channelId, messageId, content) {
        return this.request('PATCH', `/channels/${channelId}/messages/${messageId}`, { content });
    },

    async deleteMessage(channelId, messageId) {
        return this.request('DELETE', `/channels/${channelId}/messages/${messageId}`);
    },

    // Reactions
    async addReaction(channelId, messageId, emoji) {
        return this.request('PUT', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
    },

    async removeReaction(channelId, messageId, emoji) {
        return this.request('DELETE', `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`);
    },

    async getReactions(channelId, messageId) {
        return this.request('GET', `/channels/${channelId}/messages/${messageId}/reactions`);
    },

    // Relationships
    async getRelationships() {
        return this.request('GET', '/relationships/@me');
    },

    async sendFriendRequest(userId, message = null) {
        const data = { user_id: userId };
        if (message) data.message = message;
        return this.request('POST', '/relationships', data);
    },

    async acceptFriendRequest(userId) {
        return this.request('PUT', `/relationships/${userId}/accept`);
    },

    async removeRelationship(userId) {
        return this.request('DELETE', `/relationships/${userId}`);
    },

    async blockUser(userId) {
        return this.request('POST', '/relationships/block', { user_id: userId });
    },

    // Webhooks
    async createWebhook(channelId, name, avatarUrl = null) {
        const data = { channel_id: channelId, name };
        if (avatarUrl) data.avatar_url = avatarUrl;
        return this.request('POST', '/webhooks', data);
    },

    async getWebhook(webhookId) {
        return this.request('GET', `/webhooks/${webhookId}`);
    },

    async deleteWebhook(webhookId) {
        return this.request('DELETE', `/webhooks/${webhookId}`);
    },

    // Status
    async getHealth() {
        return this.request('GET', '/health');
    },

    async getVersion() {
        return this.request('GET', '/version');
    },

    async getStatus() {
        return this.request('GET', '/status');
    },

    // 2FA Management
    async enable2FA(password) {
        return this.request('POST', '/auth/2fa/enable', { password });
    },

    async confirm2FA(code) {
        return this.request('POST', '/auth/2fa/confirm', { code });
    },

    async disable2FA(password, code) {
        return this.request('POST', '/auth/2fa/disable', { password, code });
    },

    async get2FAStatus() {
        return this.request('GET', '/auth/2fa/status');
    },

    // Sessions
    async getSessions() {
        return this.request('GET', '/auth/sessions');
    },

    async revokeSession(sessionId) {
        return this.request('DELETE', `/auth/sessions/${sessionId}`);
    },

    // Server Members
    async getServerMembers(serverId, limit = 100, after = null) {
        let url = `/servers/${serverId}/members?limit=${limit}`;
        if (after) url += `&after=${after}`;
        return this.request('GET', url);
    },

    async updateMember(serverId, userId, data) {
        return this.request('PATCH', `/servers/${serverId}/members/${userId}`, data);
    },

    async kickMember(serverId, userId, reason = null) {
        return this.request('DELETE', `/servers/${serverId}/members/${userId}`, { reason });
    },

    async banMember(serverId, userId, reason = null, deleteMessageDays = 0) {
        return this.request('PUT', `/servers/${serverId}/bans/${userId}`, {
            reason, delete_message_days: deleteMessageDays
        });
    },

    async unbanMember(serverId, userId) {
        return this.request('DELETE', `/servers/${serverId}/bans/${userId}`);
    },

    async getBans(serverId) {
        return this.request('GET', `/servers/${serverId}/bans`);
    },

    // Roles
    async getRoles(serverId) {
        return this.request('GET', `/servers/${serverId}/roles`);
    },

    async createRole(serverId, data) {
        return this.request('POST', `/servers/${serverId}/roles`, data);
    },

    async updateRole(serverId, roleId, data) {
        return this.request('PATCH', `/servers/${serverId}/roles/${roleId}`, data);
    },

    async deleteRole(serverId, roleId) {
        return this.request('DELETE', `/servers/${serverId}/roles/${roleId}`);
    },

    // Invites
    async createInvite(channelId, maxAge = 86400, maxUses = 0, temporary = false) {
        return this.request('POST', `/channels/${channelId}/invites`, {
            max_age: maxAge, max_uses: maxUses, temporary
        });
    },

    async getInvite(inviteCode) {
        return this.request('GET', `/invites/${inviteCode}`);
    },

    async joinServer(inviteCode) {
        return this.request('POST', `/invites/${inviteCode}`);
    },

    async deleteInvite(inviteCode) {
        return this.request('DELETE', `/invites/${inviteCode}`);
    },

    async getServerInvites(serverId) {
        return this.request('GET', `/servers/${serverId}/invites`);
    },

    // Channel Management
    async createChannel(serverId, data) {
        return this.request('POST', `/servers/${serverId}/channels`, data);
    },

    async getPinnedMessages(channelId) {
        return this.request('GET', `/channels/${channelId}/pins`);
    },

    async pinMessage(channelId, messageId) {
        return this.request('PUT', `/channels/${channelId}/pins/${messageId}`);
    },

    async unpinMessage(channelId, messageId) {
        return this.request('DELETE', `/channels/${channelId}/pins/${messageId}`);
    },

    async triggerTyping(channelId) {
        return this.request('POST', `/channels/${channelId}/typing`);
    },

    // DMs
    async getDMChannels() {
        return this.request('GET', '/users/@me/channels');
    },

    async createDM(userId) {
        return this.request('POST', '/users/@me/channels', { recipient_id: userId });
    },

    // Search
    async searchMessages(channelId, query, limit = 25) {
        return this.request('GET', `/channels/${channelId}/messages/search?content=${encodeURIComponent(query)}&limit=${limit}`);
    },

    // Audit Log
    async getAuditLog(serverId, limit = 50) {
        return this.request('GET', `/servers/${serverId}/audit-logs?limit=${limit}`);
    },

    // Emojis
    async getServerEmojis(serverId) {
        return this.request('GET', `/servers/${serverId}/emojis`);
    },

    async deleteEmoji(serverId, emojiId) {
        return this.request('DELETE', `/servers/${serverId}/emojis/${emojiId}`);
    },

    // File uploads (using FormData)
    async uploadFile(endpoint, file) {
        const formData = new FormData();
        formData.append('file', file);
        
        try {
            const response = await fetch(this.baseUrl + endpoint, {
                method: 'POST',
                credentials: 'same-origin',
                body: formData
            });
            return await response.json();
        } catch (error) {
            return { error: { code: 0, message: error.message } };
        }
    },

    async uploadAvatar(file) {
        return this.uploadFile('/users/@me/avatar', file);
    },

    async uploadServerIcon(serverId, file) {
        return this.uploadFile(`/servers/${serverId}/icon`, file);
    },

    async uploadAttachment(channelId, file) {
        return this.uploadFile(`/channels/${channelId}/attachments`, file);
    }
};
