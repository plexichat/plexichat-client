/**
 * Server Permissions Module
 * Permission calculation helpers extracted from servers.js
 */

/**
 * Check if the current user has a permission in a server
 * @param {string} serverId - Server ID
 * @param {string} permission - Permission name (e.g. 'server.manage')
 * @returns {boolean}
 */
function hasPermission(serverId, permission) {
    if (!serverId) return false;

    // Server owner always has all permissions
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    if (server && String(server.owner_id) === String(AppState.currentUser?.id)) {
        return true;
    }

    const perms = AppState.permissions?.[serverId];
    if (!perms) return false;

    // Administrator bypass
    if (perms['administrator']) return true;

    // Direct match
    if (perms[permission]) return true;

    // Wildcard match
    const parts = permission.split('.');
    if (parts.length > 1) {
        if (perms[`${parts[0]}.*`]) return true;
    }

    return !!perms['*'];
}

// Available permissions reference (used in role management)
const AVAILABLE_PERMISSIONS = {
    'administrator': 'Grants all permissions and bypasses all restrictions',
    'server.manage': 'Edit server settings, channels, roles, and invites',
    'server.delete': 'Delete the server',
    'channels.create': 'Create new channels',
    'channels.edit': 'Edit channel names, topics, and settings',
    'channels.delete': 'Delete channels',
    'channels.manage': 'Manage all channel settings',
    'members.manage': 'Kick, ban, and manage member roles',
    'members.timeout': 'Timeout members',
    'members.invite': 'Create and share invite links',
    'messages.send': 'Send messages in text channels',
    'messages.edit': 'Edit own messages',
    'messages.manage': 'Edit and delete any messages',
    'messages.pin': 'Pin messages',
    'reactions.add': 'Add reactions to messages',
    'reactions.manage': 'Remove any reactions',
    'voice.connect': 'Connect to voice channels',
    'voice.speak': 'Speak in voice channels',
    'voice.mute': 'Mute other members in voice channels',
    'voice.deafen': 'Deafen other members in voice channels',
    'voice.move': 'Move members between voice channels',
    'webhooks.manage': 'Create and manage webhooks',
    'emoji.manage': 'Upload and manage custom emojis',
    'stickers.manage': 'Upload and manage stickers',
    'audit.view': 'View audit logs',
    'bots.add': 'Add bots to the server',
    'artifact.view': 'View artifacts (whiteboards, docs, code)',
    'artifact.create': 'Create artifacts in the server',
    'artifact.edit': 'Edit artifacts',
    'artifact.delete': 'Delete artifacts',
    'artifact.manage_retention': 'Manage artifact retention',
    '*': 'Wildcard — grants all current and future permissions',
};

// Attach to window for backward compatibility
window.hasPermission = hasPermission;
window.AVAILABLE_PERMISSIONS = AVAILABLE_PERMISSIONS;

// ES module exports
export { hasPermission, AVAILABLE_PERMISSIONS };
