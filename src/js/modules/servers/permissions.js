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

// Available permissions reference (used in role management).
// IMPORTANT: this catalog mirrors the backend's SERVER_PERMISSIONS in
// plexichat/src/core/servers/models.py key-for-key. Granting a permission
// name the backend does not define is silently ignored by the server, so
// the two catalogs MUST stay in sync.
const AVAILABLE_PERMISSIONS = {
    // Server management
    'administrator': 'Full administrator access (bypasses all checks)',
    'server.manage': 'Manage server settings',
    'server.view_audit_log': 'View audit log',
    'server.automod': 'Manage server auto-moderation rules',
    // Channel management
    'channels.manage': 'Create, edit, delete channels',
    'channels.view': 'View channels',
    // Role management
    'roles.manage': 'Create, edit, delete roles',
    // Member management
    'members.kick': 'Kick members',
    'members.ban': 'Ban members',
    'bans.view': 'View server bans',
    'members.manage_nicknames': "Change other members' nicknames",
    'members.manage_roles': 'Assign and remove roles',
    // Invite management
    'invites.create': 'Create invites',
    'invites.manage': 'Manage and delete invites',
    // Emoji management
    'emojis.manage': 'Create, edit, delete custom emojis',
    // Message permissions
    'messages.send': 'Send messages',
    'messages.read': 'Read messages',
    'messages.manage': "Delete other members' messages",
    'messages.embed_links': 'Embed links',
    'messages.attach_files': 'Attach files',
    'messages.mention_everyone': 'Use @everyone and @here',
    'messages.add_reactions': 'Add reactions',
    'messages.use_external_emojis': 'Use external emojis',
    'messages.bypass_slowmode': 'Bypass channel slowmode',
    'messages.export_transcript': 'Export chat transcripts',
    // Voice permissions
    'voice.connect': 'Connect to voice channels',
    'voice.speak': 'Speak in voice channels',
    'voice.mute_members': 'Mute other members',
    'voice.deafen_members': 'Deafen other members',
    'voice.move_members': 'Move members between channels',
    // Event permissions
    'events.manage': 'Create, edit, delete scheduled events',
    'events.view': 'View scheduled events',
    // Thread permissions
    'threads.manage': 'Manage, archive, lock and delete threads',
    'threads.create_public': 'Create public threads',
    'threads.create_private': 'Create private threads',
    // Template / onboarding permissions
    'templates.manage': 'Create and manage server templates',
    'onboarding.manage': 'Manage welcome screen and onboarding',
    // Artifact permissions (PlexiScribe / PlexiScript / PlexiBoard)
    'artifact.view': 'View artifacts',
    'artifact.create': 'Create artifacts',
    'artifact.edit': 'Edit artifacts',
    'artifact.delete': 'Delete artifacts',
    'artifact.manage_retention': 'Manage artifact retention',
    // Wildcard
    '*': 'Wildcard — grants all current and future permissions',
};

// Attach to window for backward compatibility
window.hasPermission = hasPermission;
window.AVAILABLE_PERMISSIONS = AVAILABLE_PERMISSIONS;

// ES module exports
export { hasPermission, AVAILABLE_PERMISSIONS };
