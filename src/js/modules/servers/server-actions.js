/**
 * Server Actions Module
 * Joining, creating, leaving, editing servers.
 * Extracted from servers.js
 */

/** Server template definitions */
const SERVER_TEMPLATES = {
    blank: {
        channels: []
    },
    gaming: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General chat' },
            { name: 'looking-for-group', channel_type: 'text', topic: 'Find teammates' },
            { name: 'clips', channel_type: 'text', topic: 'Share your best moments' },
            { name: 'voice-chat', channel_type: 'voice' },
            { name: 'game-night', channel_type: 'voice' }
        ]
    },
    study: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'General discussion' },
            { name: 'resources', channel_type: 'text', topic: 'Share study materials' },
            { name: 'questions', channel_type: 'text', topic: 'Ask for help' },
            { name: 'study-room', channel_type: 'voice' },
            { name: 'quiet-focus', channel_type: 'voice' }
        ]
    },
    team: {
        channels: [
            { name: 'announcements', channel_type: 'text', topic: 'Important updates' },
            { name: 'general', channel_type: 'text', topic: 'Team chat' },
            { name: 'projects', channel_type: 'text', topic: 'Project discussions' },
            { name: 'random', channel_type: 'text', topic: 'Off-topic chat' },
            { name: 'meeting-room', channel_type: 'voice' },
            { name: 'standup', channel_type: 'voice' }
        ]
    },
    community: {
        channels: [
            { name: 'welcome', channel_type: 'text', topic: 'Say hello!' },
            { name: 'rules', channel_type: 'text', topic: 'Community guidelines' },
            { name: 'general', channel_type: 'text', topic: 'Main chat' },
            { name: 'introductions', channel_type: 'text', topic: 'Introduce yourself' },
            { name: 'off-topic', channel_type: 'text', topic: 'Random discussions' },
            { name: 'lounge', channel_type: 'voice' }
        ]
    },
    friends: {
        channels: [
            { name: 'general', channel_type: 'text', topic: 'Hang out' },
            { name: 'memes', channel_type: 'text', topic: 'Share funny stuff' },
            { name: 'plans', channel_type: 'text', topic: 'Make plans' },
            { name: 'hangout', channel_type: 'voice' }
        ]
    }
};

async function createServer(name, description, template = 'blank') {
    const result = await PlexiAPI.createServer(name, description);
    if (result.error) {
        showToast('Failed to create server: ' + result.error.message, 'error');
        return null;
    }

    // Apply template channels if not blank
    const templateDef = SERVER_TEMPLATES[template];
    if (templateDef && templateDef.channels && templateDef.channels.length > 0) {
        showToast('Creating channels from template...', 'info');
        for (const ch of templateDef.channels) {
            await PlexiAPI.createChannel(result.id, {
                name: ch.name,
                channel_type: ch.channel_type,
                topic: ch.topic || null
            });
        }
    }

    showToast('Server created!', 'success');
    await loadServers();

    if (typeof renderServerList === 'function') {
        await renderServerList();
    }

    setTimeout(() => {
        selectServer(result.id);
    }, 200);

    return result;
}

async function deleteServer(serverId) {
    const server = AppState.servers.find(s => s.id === serverId);
    if (!server) return;

    const serverName = prompt(`To delete "${server.name}", type the server name to confirm:`);
    if (!serverName) return;

    if (serverName !== server.name) {
        showToast('Server name does not match. Deletion cancelled.', 'error');
        return;
    }

    const result = await PlexiAPI.deleteServer(serverId);
    if (result.error) {
        showToast('Failed to delete server: ' + result.error.message, 'error');
        return;
    }

    showToast('Server deleted', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    await loadServers();
    selectServer('home');
}

async function leaveServer(serverId) {
    if (!confirm('Are you sure you want to leave this server?')) return;

    const result = await PlexiAPI.kickMember(serverId, AppState.currentUser.id);
    if (result.error) {
        showToast('Failed to leave server: ' + result.error.message, 'error');
        return;
    }

    showToast('Left server', 'success');
    AppState.currentServer = null;
    AppState.currentChannel = null;
    await loadServers();
    selectServer('home');
}

async function updateServer(serverId, data) {
    const result = await PlexiAPI.updateServer(serverId, data);
    if (result.error) {
        showToast('Failed to update server: ' + result.error.message, 'error');
        return null;
    }

    showToast('Server updated', 'success');
    await loadServers();
    return result;
}

async function joinServer(inviteCode) {
    const code = inviteCode.replace(/.*\/invite\//, '').trim();

    const result = await PlexiAPI.joinServer(code);
    if (result.error) {
        showToast('Failed to join server: ' + result.error.message, 'error');
        return null;
    }

    showToast('Joined server!', 'success');
    await loadServers();
    if (result.server_id) selectServer(result.server_id);
    return result;
}

async function handleInviteCode(code) {
    if (!code) return;

    const inviteCode = code.replace(/.*\/invite\//, '').trim();

    try {
        const invite = await PlexiAPI.getInvite(inviteCode);

        if (invite.error) {
            let msg = 'Invalid or expired invite code';
            if (invite.error.message && invite.error.message.includes('expired')) msg = 'This invite has expired';
            if (invite.error.message && invite.error.message.includes('maximum uses')) msg = 'This invite has reached maximum uses';

            showToast(msg, 'error');
            return;
        }

        const isJoined = invite.server_id && AppState.servers.some(s => String(s.id) === String(invite.server_id));
        if (isJoined) {
            showToast(`You are already a member of ${invite.server_name || 'this server'}!`, 'info');
            if (invite.server_id) selectServer(invite.server_id);
            return;
        }

        const confirmJoin = confirm(`Join "${invite.server_name || 'this server'}"?`);
        if (confirmJoin) {
            await joinServer(inviteCode);
        }
    } catch (err) {
        console.error('Error handling invite:', err);
        showToast('Failed to process invite', 'error');
    }
}

// Attach to window for backward compatibility
window.SERVER_TEMPLATES = SERVER_TEMPLATES;
window.createServer = createServer;
window.deleteServer = deleteServer;
window.leaveServer = leaveServer;
window.updateServer = updateServer;
window.joinServer = joinServer;
window.handleInviteCode = handleInviteCode;

// ES module exports
export { SERVER_TEMPLATES, createServer, deleteServer, leaveServer, updateServer, joinServer, handleInviteCode };
