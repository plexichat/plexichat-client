/**
 * @typedef {Object} Relationship
 * @property {string|number} user_id - The user ID
 * @property {string} [username] - The username
 * @property {string} status - Relationship status: 'friend' | 'pending_incoming' | 'pending_outgoing' | 'blocked'
 * @property {string} [message] - Friend request message
 * @property {Object} [presence] - User presence info
 * @property {string} [presence.status] - Presence status: 'online' | 'idle' | 'dnd' | 'offline' | 'invisible'
 * @property {string} [presence.custom_status] - Custom status text
 * @property {string} [presence.custom_emoji] - Custom status emoji
 * @property {string} [avatar_url] - Avatar URL
 */

/**
 * @typedef {Object} DMChannel
 * @property {string|number} id - Channel ID
 * @property {Object} recipient - Recipient user info
 * @property {string|number} recipient.id - Recipient user ID
 * @property {string} recipient.username - Recipient username
 */

/**
 * @typedef {Object} PersonalNote
 * @property {string} id - Note ID
 * @property {string} content - Note content
 * @property {number} created_at - Creation timestamp
 * @property {number|null} edited_at - Edit timestamp or null
 */

/**
 * @typedef {Object} UserProfile
 * @property {string|number} id - User ID
 * @property {string} username - Username
 * @property {string} [avatar_url] - Avatar URL
 * @property {string} [created_at] - Account creation date
 * @property {Object} [presence] - Presence info
 * @property {string} [presence.status] - Presence status
 * @property {string} [presence.custom_status] - Custom status text
 * @property {string} [presence.custom_emoji] - Custom status emoji
 */

/**
 * @typedef {Object} FriendContextMenuItem
 * @property {string} label - Menu item label
 * @property {string} [action] - Action identifier
 * @property {boolean} [danger] - Whether action is destructive
 * @property {boolean} [separator] - Whether this is a separator
 * @property {Function} [handler] - Click handler
 */