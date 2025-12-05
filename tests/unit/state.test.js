/**
 * Unit tests for AppState management
 */

// Mock AppState
const AppState = {
    currentUser: null,
    currentServer: null,
    currentChannel: null,
    servers: [],
    channels: {},
    messages: {},
    relationships: [],
    typingUsers: {},
    ws: null,
    wsReconnectAttempts: 0,
    replyingTo: null,
    editingMessage: null,

    reset() {
        this.currentUser = null;
        this.currentServer = null;
        this.currentChannel = null;
        this.servers = [];
        this.channels = {};
        this.messages = {};
        this.relationships = [];
        this.typingUsers = {};
        this.ws = null;
        this.wsReconnectAttempts = 0;
        this.replyingTo = null;
        this.editingMessage = null;
    },

    setCurrentUser(user) {
        this.currentUser = user;
    },

    setCurrentServer(server) {
        this.currentServer = server;
    },

    setCurrentChannel(channel) {
        this.currentChannel = channel;
    },

    addServer(server) {
        if (!this.servers.find(s => s.id === server.id)) {
            this.servers.push(server);
        }
    },

    removeServer(serverId) {
        this.servers = this.servers.filter(s => s.id !== serverId);
        delete this.channels[serverId];
    },

    updateServer(serverId, updates) {
        const server = this.servers.find(s => s.id === serverId);
        if (server) {
            Object.assign(server, updates);
        }
    },

    setChannels(serverId, channels) {
        this.channels[serverId] = channels;
    },

    addChannel(serverId, channel) {
        if (!this.channels[serverId]) {
            this.channels[serverId] = [];
        }
        if (!this.channels[serverId].find(c => c.id === channel.id)) {
            this.channels[serverId].push(channel);
        }
    },

    removeChannel(serverId, channelId) {
        if (this.channels[serverId]) {
            this.channels[serverId] = this.channels[serverId].filter(c => c.id !== channelId);
        }
        delete this.messages[channelId];
    },

    setMessages(channelId, messages) {
        this.messages[channelId] = messages;
    },

    addMessage(channelId, message) {
        if (!this.messages[channelId]) {
            this.messages[channelId] = [];
        }
        if (!this.messages[channelId].find(m => m.id === message.id)) {
            this.messages[channelId].push(message);
        }
    },

    updateMessage(channelId, messageId, updates) {
        const messages = this.messages[channelId];
        if (messages) {
            const message = messages.find(m => m.id === messageId);
            if (message) {
                Object.assign(message, updates);
            }
        }
    },

    removeMessage(channelId, messageId) {
        if (this.messages[channelId]) {
            this.messages[channelId] = this.messages[channelId].filter(m => m.id !== messageId);
        }
    },

    setRelationships(relationships) {
        this.relationships = relationships;
    },

    addRelationship(relationship) {
        if (!this.relationships.find(r => r.id === relationship.id)) {
            this.relationships.push(relationship);
        }
    },

    removeRelationship(relationshipId) {
        this.relationships = this.relationships.filter(r => r.id !== relationshipId);
    },

    setTyping(channelId, userId, username) {
        if (!this.typingUsers[channelId]) {
            this.typingUsers[channelId] = {};
        }
        this.typingUsers[channelId][userId] = { username, timestamp: Date.now() };
    },

    clearTyping(channelId, userId) {
        if (this.typingUsers[channelId]) {
            delete this.typingUsers[channelId][userId];
        }
    }
};

describe('AppState', () => {
    beforeEach(() => {
        AppState.reset();
    });

    describe('reset', () => {
        test('should reset all state to initial values', () => {
            AppState.currentUser = { id: 1 };
            AppState.servers = [{ id: 1 }];
            AppState.messages = { '1': [{ id: 1 }] };
            
            AppState.reset();
            
            expect(AppState.currentUser).toBeNull();
            expect(AppState.servers).toEqual([]);
            expect(AppState.messages).toEqual({});
        });
    });

    describe('user management', () => {
        test('should set current user', () => {
            const user = { id: 1, username: 'testuser' };
            AppState.setCurrentUser(user);
            expect(AppState.currentUser).toEqual(user);
        });
    });

    describe('server management', () => {
        test('should set current server', () => {
            const server = { id: 1, name: 'Test Server' };
            AppState.setCurrentServer(server);
            expect(AppState.currentServer).toEqual(server);
        });

        test('should add server', () => {
            const server = { id: 1, name: 'Test Server' };
            AppState.addServer(server);
            expect(AppState.servers).toContainEqual(server);
        });

        test('should not add duplicate server', () => {
            const server = { id: 1, name: 'Test Server' };
            AppState.addServer(server);
            AppState.addServer(server);
            expect(AppState.servers).toHaveLength(1);
        });

        test('should remove server and its channels', () => {
            AppState.servers = [{ id: 1 }, { id: 2 }];
            AppState.channels = { 1: [{ id: 10 }], 2: [{ id: 20 }] };
            
            AppState.removeServer(1);
            
            expect(AppState.servers).toHaveLength(1);
            expect(AppState.servers[0].id).toBe(2);
            expect(AppState.channels[1]).toBeUndefined();
        });

        test('should update server', () => {
            AppState.servers = [{ id: 1, name: 'Old Name' }];
            AppState.updateServer(1, { name: 'New Name' });
            expect(AppState.servers[0].name).toBe('New Name');
        });
    });

    describe('channel management', () => {
        test('should set current channel', () => {
            const channel = { id: 1, name: 'general' };
            AppState.setCurrentChannel(channel);
            expect(AppState.currentChannel).toEqual(channel);
        });

        test('should set channels for server', () => {
            const channels = [{ id: 1 }, { id: 2 }];
            AppState.setChannels('server1', channels);
            expect(AppState.channels['server1']).toEqual(channels);
        });

        test('should add channel to server', () => {
            const channel = { id: 1, name: 'general' };
            AppState.addChannel('server1', channel);
            expect(AppState.channels['server1']).toContainEqual(channel);
        });

        test('should not add duplicate channel', () => {
            const channel = { id: 1, name: 'general' };
            AppState.addChannel('server1', channel);
            AppState.addChannel('server1', channel);
            expect(AppState.channels['server1']).toHaveLength(1);
        });

        test('should remove channel and its messages', () => {
            AppState.channels = { 'server1': [{ id: 1 }, { id: 2 }] };
            AppState.messages = { 1: [{ id: 100 }], 2: [{ id: 200 }] };
            
            AppState.removeChannel('server1', 1);
            
            expect(AppState.channels['server1']).toHaveLength(1);
            expect(AppState.messages[1]).toBeUndefined();
        });
    });

    describe('message management', () => {
        test('should set messages for channel', () => {
            const messages = [{ id: 1 }, { id: 2 }];
            AppState.setMessages('channel1', messages);
            expect(AppState.messages['channel1']).toEqual(messages);
        });

        test('should add message to channel', () => {
            const message = { id: 1, content: 'Hello' };
            AppState.addMessage('channel1', message);
            expect(AppState.messages['channel1']).toContainEqual(message);
        });

        test('should not add duplicate message', () => {
            const message = { id: 1, content: 'Hello' };
            AppState.addMessage('channel1', message);
            AppState.addMessage('channel1', message);
            expect(AppState.messages['channel1']).toHaveLength(1);
        });

        test('should update message', () => {
            AppState.messages = { 'channel1': [{ id: 1, content: 'Old' }] };
            AppState.updateMessage('channel1', 1, { content: 'New', edited_at: 123 });
            expect(AppState.messages['channel1'][0].content).toBe('New');
            expect(AppState.messages['channel1'][0].edited_at).toBe(123);
        });

        test('should remove message', () => {
            AppState.messages = { 'channel1': [{ id: 1 }, { id: 2 }] };
            AppState.removeMessage('channel1', 1);
            expect(AppState.messages['channel1']).toHaveLength(1);
            expect(AppState.messages['channel1'][0].id).toBe(2);
        });
    });

    describe('relationship management', () => {
        test('should set relationships', () => {
            const relationships = [{ id: 1, status: 'friend' }];
            AppState.setRelationships(relationships);
            expect(AppState.relationships).toEqual(relationships);
        });

        test('should add relationship', () => {
            const relationship = { id: 1, status: 'friend' };
            AppState.addRelationship(relationship);
            expect(AppState.relationships).toContainEqual(relationship);
        });

        test('should not add duplicate relationship', () => {
            const relationship = { id: 1, status: 'friend' };
            AppState.addRelationship(relationship);
            AppState.addRelationship(relationship);
            expect(AppState.relationships).toHaveLength(1);
        });

        test('should remove relationship', () => {
            AppState.relationships = [{ id: 1 }, { id: 2 }];
            AppState.removeRelationship(1);
            expect(AppState.relationships).toHaveLength(1);
            expect(AppState.relationships[0].id).toBe(2);
        });
    });

    describe('typing indicators', () => {
        test('should set typing user', () => {
            AppState.setTyping('channel1', 'user1', 'TestUser');
            expect(AppState.typingUsers['channel1']['user1']).toMatchObject({
                username: 'TestUser'
            });
            expect(AppState.typingUsers['channel1']['user1'].timestamp).toBeDefined();
        });

        test('should clear typing user', () => {
            AppState.typingUsers = { 'channel1': { 'user1': { username: 'Test' } } };
            AppState.clearTyping('channel1', 'user1');
            expect(AppState.typingUsers['channel1']['user1']).toBeUndefined();
        });

        test('should handle clearing non-existent typing', () => {
            expect(() => AppState.clearTyping('channel1', 'user1')).not.toThrow();
        });
    });
});
