/**
 * Server Permissions Module
 * Permission calculation helpers extracted from servers.js
 */

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

/**
 * Check if the current user has a permission in a server
 * @param {string} serverId - Server ID
 * @param {string} permission - Permission name (e.g. 'server.manage')
 * @returns {boolean}
 */
function hasPermission(serverId, permission) {
    if (!serverId) return false;

    // Server owner always has all permissions. Require BOTH ids to be present:
    // without this guard a server with no owner_id and a not-yet-loaded user
    // make String(undefined) === String(undefined) and grant owner rights.
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    const ownerId = server?.owner_id;
    const viewerId = AppState.currentUser?.id;
    if (server && ownerId != null && viewerId != null && String(ownerId) === String(viewerId)) {
        return true;
    }

    // `serverId` can originate from a URL / invite / server payload, and the
    // permissions map is populated with `AppState.permissions[serverId] = perms`.
    // An inherited lookup (`__proto__`, `constructor`, or a polluted
    // Object.prototype) must never be treated as a real grant: read only own
    // properties, both for the per-server map and for each permission key.
    const permissionsMap = AppState.permissions;
    if (!permissionsMap || !hasOwn(permissionsMap, serverId)) return false;
    const perms = permissionsMap[serverId];
    if (!perms || typeof perms !== 'object') return false;

    const grant = (key) => hasOwn(perms, key) && !!perms[key];

    // Administrator bypass
    if (grant('administrator')) return true;

    // Direct match
    if (grant(permission)) return true;

    // Wildcard match
    const parts = permission.split('.');
    if (parts.length > 1) {
        if (grant(`${parts[0]}.*`)) return true;
    }

    return grant('*');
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
    // Webhook management
    'webhooks.manage': 'Create and manage webhooks',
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
};

// Attach to window for backward compatibility
window.hasPermission = hasPermission;
window.AVAILABLE_PERMISSIONS = AVAILABLE_PERMISSIONS;

// ES module exports
export { hasPermission, AVAILABLE_PERMISSIONS };
