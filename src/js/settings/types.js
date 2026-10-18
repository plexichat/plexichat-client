/**
 * Settings Module - Shared Type Definitions
 * @module settings/types
 */

/**
 * @typedef {Object} User
 * @property {string} id - User ID
 * @property {string} username - Username
 * @property {string} email - Email address
 * @property {string} [avatar_url] - Avatar URL
 * @property {boolean} [totp_enabled] - Whether 2FA is enabled
 */

/**
 * @typedef {Object} Session
 * @property {string} id - Session ID
 * @property {string} [device] - Device name
 * @property {string} [user_agent] - User agent string
 * @property {string} [ip_address] - IP address
 * @property {string|number} [last_activity] - Last activity timestamp
 * @property {boolean} [current] - Whether this is the current session
 */

/**
 * @typedef {Object} DataExportRequest
 * @property {string|number} id - Request ID
 * @property {string} status - Request status (pending, approved, generating, ready, downloaded, failed, cancelled, denied, expired)
 * @property {string} format - Export format (json, csv, etc.)
 * @property {number} requested_at - Request timestamp (Unix seconds)
 * @property {number} [completed_at] - Completion timestamp
 * @property {number} [expires_at] - Expiration timestamp
 * @property {number} [file_size_bytes] - File size in bytes
 */

/**
 * @typedef {Object} Passkey
 * @property {string|number} id - Passkey ID
 * @property {string} device_name - Device name
 * @property {number} created_at - Creation timestamp
 * @property {number} [last_used] - Last used timestamp
 */

/**
 * @typedef {Object} TwoFAStatus
 * @property {boolean} enabled - Whether 2FA is enabled
 * @property {string} [qr_uri] - QR code URI for setup
 * @property {string} [secret] - TOTP secret
 * @property {string[]} [backup_codes] - Backup codes
 */

/**
 * @typedef {Object} SessionSettings
 * @property {number} session_duration - Session duration in seconds
 * @property {boolean} extend_session - Whether to extend session on activity
 * @property {boolean} remember_device - Whether to remember device
 */

/**
 * @typedef {Object} ThemeSettings
 * @property {string} theme - Theme name (ocean, dark, light, etc.)
 * @property {string} accent - Accent color hex
 * @property {number} font_size - Font size in pixels
 * @property {boolean} compact_mode - Compact mode enabled
 * @property {boolean} always_show_timestamps - Always show timestamps
 * @property {boolean} collapsible_sidebar - Collapsible sidebar enabled
 * @property {string} layout_mode - Layout mode (next, classic, etc.)
 */

/**
 * @typedef {Object} PrivacySettings
 * @property {boolean} allow_dms_from_server_members - Allow DMs from server members
 * @property {boolean} allow_friend_requests - Allow friend requests
 * @property {boolean} show_activity_status - Show activity status
 * @property {boolean} read_receipts_enabled - Read receipts enabled
 * @property {boolean} typing_indicators_enabled - Typing indicators enabled
 * @property {boolean} compact_messages_enabled - Compact messages enabled
 * @property {boolean} show_online_status - Show online status
 * @property {string} profile_visibility - Profile visibility (everyone, friends, private)
 * @property {string} default_dm_behavior - Default DM behavior (fixed, new, etc.)
 * @property {string} [fixed_dm_id] - Fixed DM user ID
 */

/**
 * @typedef {Object} SessionData
 * @property {string} id - Session ID
 * @property {string} device - Device name
 * @property {string} ip_address - IP address
 * @property {string} last_activity - Last activity timestamp
 * @property {boolean} current - Whether this is the current session
 */

/**
 * @typedef {Object} FeedbackStatus
 * @property {boolean} enabled - Whether feedback is enabled
 * @property {boolean} can_submit - Whether user can submit feedback
 * @property {number} submissions_today - Submissions today
 * @property {number} max_per_day - Max submissions per day
 * @property {boolean} [enabled] - Alias for enabled
 */

/**
 * @typedef {Object} CloudSettings
 * @property {string} [theme] - Theme name
 * @property {string} [accent_color] - Accent color hex
 * @property {number} [font_size] - Font size in pixels
 * @property {boolean} [compact_mode] - Compact mode enabled
 * @property {boolean} [always_show_timestamps] - Always show timestamps
 * @property {boolean} [collapsible_sidebar] - Collapsible sidebar enabled
 * @property {string} [layout_mode] - Layout mode
 * @property {boolean} [allow_dms_from_server_members] - Allow DMs from server members
 * @property {boolean} [allow_friend_requests] - Allow friend requests
 * @property {boolean} [show_activity_status] - Show activity status
 * @property {boolean} [read_receipts_enabled] - Read receipts enabled
 * @property {boolean} [typing_indicators_enabled] - Typing indicators enabled
 * @property {boolean} [compact_messages_enabled] - Compact messages enabled
 * @property {boolean} [show_online_status] - Show online status
 * @property {string} [profile_visibility] - Profile visibility
 * @property {string} [default_dm_behavior] - Default DM behavior
 * @property {string} [fixed_dm_id] - Fixed DM user ID
 */

/**
 * @typedef {Object} SessionSettingsResponse
 * @property {number} session_duration - Session duration in seconds
 * @property {boolean} extend_session - Extend session on activity
 * @property {boolean} remember_device - Remember device
 */

/**
 * @typedef {Object} ServerConfig
 * @property {string} serverUrl - Server URL
 * @property {boolean} hideServerField - Whether to hide server field
 */

/**
 * @typedef {Object} ToastOptions
 * @property {string} [type='info'] - Toast type (info, success, error, warning)
 * @property {number} [duration=3000] - Duration in milliseconds
 */

/**
 * @typedef {Object} DataExportStatusLabels
 * @property {string} pending
 * @property {string} approved
 * @property {string} generating
 * @property {string} ready
 * @property {string} downloaded
 * @property {string} failed
 * @property {string} cancelled
 * @property {string} denied
 * @property {string} expired
 */