/**
 * @fileoverview Shared JSDoc @typedef type definitions for PlexiAPI modules.
 * Provides consistent type documentation across all API modules.
 */

/**
 * Standard API response envelope.
 * @typedef {Object} ApiResponse
 * @property {boolean} [success]
 * @property {*} [data]
 * @property {ApiError} [error]
 */

/**
 * API error object.
 * @typedef {Object} ApiError
 * @property {number} code - HTTP status code or error code
 * @property {string} message - Human-readable error message
 * @property {string} [reason] - Machine-readable error reason
 * @property {boolean} [auth_failed] - Whether this is an auth failure
 * @property {number} [retry_after] - Seconds to wait before retry (rate limit)
 */

/**
 * User object.
 * @typedef {Object} User
 * @property {string|number} id
 * @property {string} username
 * @property {string} [email]
 * @property {string} [avatar_url]
 * @property {string} [bio]
 * @property {string} [status]
 * @property {string} [custom_status]
 * @property {string} [custom_emoji]
 * @property {Object} [features]
 * @property {Object} [settings]
 * @property {Date} [created_at]
 */

/**
 * Server object.
 * @typedef {Object} Server
 * @property {string|number} id
 * @property {string} name
 * @property {string} [description]
 * @property {string} [icon_url]
 * @property {string|number} owner_id
 * @property {Date} [created_at]
 * @property {Object} [features]
 */

/**
 * Channel object.
 * @typedef {Object} Channel
 * @property {string|number} id
 * @property {string|number} server_id
 * @property {string} name
 * @property {number} type - Channel type (0=text, 1=dm, 2=voice, etc.)
 * @property {string} [topic]
 * @property {number} [position]
 * @property {boolean} [is_private]
 * @property {Date} [created_at]
 */

/**
 * Message object.
 * @typedef {Object} Message
 * @property {string|number} id
 * @property {string|number} channel_id
 * @property {string|number} author_id
 * @property {string} content
 * @property {Object[]} [attachments]
 * @property {Object[]} [embeds]
 * @property {Object} [poll]
 * @property {Date} [created_at]
 * @property {Date} [updated_at]
 * @property {Object[]} [reactions]
 * @property {string|number} [reply_to_id]
 */

/**
 * Reaction object.
 * @typedef {Object} Reaction
 * @property {string} emoji
 * @property {number} count
 * @property {boolean} me
 * @property {User[]} [users]
 */

/**
 * Server member object.
 * @typedef {Object} ServerMember
 * @property {User} user
 * @property {string[]} roles
 * @property {string} [nick]
 * @property {Date} [joined_at]
 * @property {boolean} [deaf]
 * @property {boolean} [mute]
 */

/**
 * Role object.
 * @typedef {Object} Role
 * @property {string|number} id
 * @property {string} name
 * @property {string} color
 * @property {number} permissions
 * @property {number} position
 * @property {boolean} mentionable
 * @property {boolean} hoist
 */

/**
 * Invite object.
 * @typedef {Object} Invite
 * @property {string} code
 * @property {Server} server
 * @property {Channel} channel
 * @property {User} inviter
 * @property {number} max_age
 * @property {number} max_uses
 * @property {number} uses
 * @property {boolean} temporary
 * @property {Date} [expires_at]
 */

/**
 * Webhook object.
 * @typedef {Object} Webhook
 * @property {string|number} id
 * @property {string|number} channel_id
 * @property {string|number} server_id
 * @property {string} name
 * @property {string} [avatar_url]
 * @property {string} token
 * @property {User} [created_by]
 */

/**
 * Bot/Application object.
 * @typedef {Object} BotApplication
 * @property {string|number} id
 * @property {string} name
 * @property {string} [description]
 * @property {string} [icon_url]
 * @property {User} [owner]
 * @property {string} [bot_token]
 * @property {string} [client_secret]
 */

/**
 * Passkey/WebAuthn credential.
 * @typedef {Object} Passkey
 * @property {string|number} id
 * @property {string} name
 * @property {Date} [created_at]
 * @property {Date} [last_used]
 */

/**
 * Session object.
 * @typedef {Object} Session
 * @property {string|number} id
 * @property {string} device
 * @property {string} ip
 * @property {string} location
 * @property {Date} last_active
 * @property {boolean} current
 */

/**
 * Settings object (key-value pairs).
 * @typedef {Object.<string, *>} UserSettings
 */

/**
 * Artifact object.
 * @typedef {Object} Artifact
 * @property {string|number} id
 * @property {string} artifact_type
 * @property {string} title
 * @property {string} [summary]
 * @property {string} status
 * @property {Object} payload
 * @property {boolean} recorded
 * @property {boolean} has_transcript
 * @property {string|number} author_id
 * @property {string|number} [conversation_id]
 * @property {string|number} [channel_id]
 * @property {string|number} [server_id]
 * @property {number} created_at
 * @property {number} updated_at
 * @property {Object} [retention_policy]
 * @property {number} [expires_at]
 * @property {string} [license_feature]
 */

/**
 * Report object.
 * @typedef {Object} Report
 * @property {string|number} id
 * @property {string} category
 * @property {string} reason
 * @property {string} status
 * @property {Date} created_at
 * @property {Date} [updated_at]
 * @property {User} [reporter]
 * @property {User} [reported_user]
 */

/**
 * Onboarding preset.
 * @typedef {Object} OnboardingPreset
 * @property {string} id
 * @property {string} name
 * @property {string} description
 * @property {Object} config
 */

/**
 * Push token.
 * @typedef {Object} PushToken
 * @property {string|number} id
 * @property {string} token
 * @property {string} platform
 * @property {string} [device_id]
 * @property {string} [app_version]
 * @property {Date} [created_at]
 */

/**
 * Upload session for chunked uploads.
 * @typedef {Object} UploadSession
 * @property {string} session_id
 * @property {number} chunk_size
 * @property {number} total_chunks
 * @property {number} uploaded_chunks
 * @property {boolean} is_complete
 */

/**
 * Media upload result.
 * @typedef {Object} MediaUploadResult
 * @property {boolean} chunked
 * @property {File} [file]
 * @property {string} [url]
 * @property {string} [attachment_id]
 * @property {Object} [error]
 */

/**
 * Cache statistics.
 * @typedef {Object} CacheStats
 * @property {number} totalEntries
 * @property {number} expiredEntries
 * @property {number} activeEntries
 * @property {number} pendingRequests
 */

/**
 * Rate limit info.
 * @typedef {Object} RateLimitInfo
 * @property {number} remaining
 * @property {number} reset
 * @property {string} endpoint
 */

/**
 * Version negotiation result.
 * @typedef {Object} VersionNegotiationResult
 * @property {boolean} compatible
 * @property {boolean} [updateRequired]
 * @property {boolean} [updateRecommended]
 * @property {string} [message]
 * @property {string} [serverVersion]
 * @property {string} [updateUrl]
 * @property {Object} [error]
 */

/**
 * Health check response.
 * @typedef {Object} HealthResponse
 * @property {string} status
 * @property {Object} [checks]
 */

/**
 * Server version info.
 * @typedef {Object} VersionInfo
 * @property {string} version
 * @property {string} [build]
 * @property {Date} [released_at]
 */

/**
 * Server status.
 * @typedef {Object} StatusInfo
 * @property {string} status
 * @property {Object} [services]
 */

/**
 * Server capabilities.
 * @typedef {Object} Capabilities
 * @property {boolean} passkeys
 * @property {boolean} voice_messages
 * @property {boolean} artifacts
 * @property {boolean} threads
 * @property {boolean} reactions
 * @property {Object} [limits]
 */

/**
 * 2FA status.
 * @typedef {Object} TwoFAStatus
 * @property {boolean} enabled
 * @property {string[]} [backup_codes]
 */

/**
 * Password requirements.
 * @typedef {Object} PasswordRequirements
 * @property {number} min_length
 * @property {boolean} require_uppercase
 * @property {boolean} require_lowercase
 * @property {boolean} require_number
 * @property {boolean} require_special
 */

/**
 * Data export request.
 * @typedef {Object} DataExportRequest
 * @property {string|number} id
 * @property {string} status
 * @property {string} format
 * @property {Date} requested_at
 * @property {Date} [completed_at]
 * @property {string} [download_url]
 */

/**
 * Audit log entry.
 * @typedef {Object} AuditLogEntry
 * @property {string|number} id
 * @property {string} action
 * @property {User} actor
 * @property {Object} target
 * @property {Object} changes
 * @property {Date} timestamp
 */

/**
 * Relationship/friend object.
 * @typedef {Object} Relationship
 * @property {User} user
 * @property {string} type - 'friend', 'blocked', 'pending_outgoing', 'pending_incoming'
 * @property {Date} [since]
 */

/**
 * Poll object.
 * @typedef {Object} Poll
 * @property {string|number} id
 * @property {string} question
 * @property {Object[]} options
 * @property {boolean} multiple
 * @property {Date} ends_at
 * @property {Object} [results]
 */

/**
 * Scheduled message.
 * @typedef {Object} ScheduledMessage
 * @property {string|number} id
 * @property {string|number} conversation_id
 * @property {string} content
 * @property {Date} scheduled_at
 * @property {string} status
 */

/**
 * Bookmark.
 * @typedef {Object} Bookmark
 * @property {string|number} message_id
 * @property {string|number} conversation_id
 * @property {string} [label]
 * @property {Date} created_at
 */

/**
 * Message reminder.
 * @typedef {Object} Reminder
 * @property {string|number} id
 * @property {string|number} message_id
 * @property {string|number} conversation_id
 * @property {string|number} [channel_id]
 * @property {string} [preset] - one_hour, tomorrow, next_week, or custom
 * @property {number} [due_at] - epoch milliseconds
 * @property {string} [due_at_iso] - ISO-8601 due instant
 * @property {boolean} [due] - computed: due_at is at or before now
 * @property {string} [channel_name]
 * @property {string} [content_preview]
 */

/**
 * User profile (extended) — the object returned under the ``profile`` key of
 * GET/PATCH /features/users/{id}/profile. Matches ProfileManager.get_profile.
 * @typedef {Object} UserProfile
 * @property {string|number} [user_id]
 * @property {string} [bio]
 * @property {string} [banner_url]
 * @property {string} [accent_color] - validated #RRGGBB, absent/null when unset
 * @property {Array<{platform: string, url: string}>} [social_links]
 * @property {string} [custom_status_text]
 * @property {string} [custom_status_emoji]
 * @property {number} [custom_status_expires_at] - epoch ms
 * @property {string} [pronouns]
 * @property {string} [location]
 * @property {string} [timezone]
 * @property {number} created_at - epoch ms
 * @property {number} updated_at - epoch ms
 */

/**
 * Last chat position.
 * @typedef {Object} LastChat
 * @property {string|number} conversation_id
 * @property {string|number} [last_message_id]
 * @property {number} [scroll_position]
 */

/**
 * Thread slowmode config.
 * @typedef {Object} ThreadSlowmode
 * @property {string|number} thread_id
 * @property {number} interval_ms
 */

/**
 * Feature flags / tier info.
 * @typedef {Object} UserFeatures
 * @property {string} tier
 * @property {string[]} badges
 * @property {Object} limits
 */

/**
 * Server features (discovery).
 * @typedef {Object} ServerFeatures
 * @property {string[]} features
 * @property {Object} limits
 */

/**
 * Emoji object.
 * @typedef {Object} Emoji
 * @property {string|number} id
 * @property {string} name
 * @property {string} url
 * @property {boolean} animated
 * @property {User} [creator]
 */

/**
 * Automod rule.
 * @typedef {Object} AutomodRule
 * @property {string|number} id
 * @property {string} name
 * @property {string} event_type
 * @property {Object} trigger
 * @property {Object} actions
 * @property {boolean} enabled
 */

/**
 * Automod violation.
 * @typedef {Object} AutomodViolation
 * @property {string|number} id
 * @property {string|number} rule_id
 * @property {User} user
 * @property {Channel} channel
 * @property {string} action_taken
 * @property {Date} timestamp
 */

/**
 * Blocked IP (admin).
 * @typedef {Object} BlockedIP
 * @property {string} ip_address
 * @property {string} [reason]
 * @property {Date} [expires_at]
 * @property {Date} created_at
 */

/**
 * Rate limit bucket info.
 * @typedef {Object} RateLimitBucket
 * @property {string} bucket
 * @property {number} remaining
 * @property {number} reset
 * @property {string} endpoint
 */

/**
 * Upload progress callback data.
 * @typedef {Object} UploadProgress
 * @property {number} uploaded
 * @property {number} total
 * @property {number} percent
 */

/**
 * Generic request options.
 * @typedef {Object} RequestOptions
 * @property {boolean} [useCache=true]
 * @property {number} [retryCount=0]
 * @property {number} [timeout=30000]
 */

/**
 * Pagination parameters.
 * @typedef {Object} PaginationParams
 * @property {number} [limit=50]
 * @property {number} [offset=0]
 * @property {string|number} [before]
 * @property {string|number} [after]
 */

/**
 * User presence.
 * @typedef {Object} Presence
 * @property {string} status - 'online', 'idle', 'dnd', 'offline'
 * @property {string} [custom_status]
 * @property {string} [custom_emoji]
 * @property {Date} [last_active]
 */

/**
 * Permission flags.
 * @typedef {Object} Permissions
 * @property {string} permissions - Bitwise permission string
 */

/**
 * Bans list entry.
 * @typedef {Object} BanEntry
 * @property {User} user
 * @property {string} [reason]
 * @property {number} [delete_message_days]
 * @property {Date} [created_at]
 */

// The definitions above are JSDoc @typedefs only. Domain modules import these
// names purely for documentation (`import { ApiResponse } from './types.js'`).
// Re-export them as runtime bindings so those imports resolve without warnings.
export const ApiResponse = undefined;
export const ApiError = undefined;
export const User = undefined;
export const Server = undefined;
export const Channel = undefined;
export const Message = undefined;
export const Reaction = undefined;
export const ServerMember = undefined;
export const Role = undefined;
export const Invite = undefined;
export const Webhook = undefined;
export const BotApplication = undefined;
export const Passkey = undefined;
export const Session = undefined;
export const UserSettings = undefined;
export const Artifact = undefined;
export const Report = undefined;
export const OnboardingPreset = undefined;
export const PushToken = undefined;
export const UploadSession = undefined;
export const MediaUploadResult = undefined;
export const CacheStats = undefined;
export const RateLimitInfo = undefined;
export const VersionNegotiationResult = undefined;
export const HealthResponse = undefined;
export const VersionInfo = undefined;
export const StatusInfo = undefined;
export const Capabilities = undefined;
export const TwoFAStatus = undefined;
export const PasswordRequirements = undefined;
export const DataExportRequest = undefined;
export const AuditLogEntry = undefined;
export const Relationship = undefined;
export const Poll = undefined;
export const ScheduledMessage = undefined;
export const Bookmark = undefined;
export const Reminder = undefined;
export const UserProfile = undefined;
export const LastChat = undefined;
export const ThreadSlowmode = undefined;
export const UserFeatures = undefined;
export const ServerFeatures = undefined;
export const Emoji = undefined;
export const AutomodRule = undefined;
export const AutomodViolation = undefined;
export const BlockedIP = undefined;
export const RateLimitBucket = undefined;
export const UploadProgress = undefined;
export const RequestOptions = undefined;
export const PaginationParams = undefined;
export const Presence = undefined;
export const Permissions = undefined;
export const BanEntry = undefined;
export const Sticker = undefined;