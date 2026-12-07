/**
 * Shared JSDoc type definitions for PlexiFeatures modules
 * @module features/types
 */

/**
 * @typedef {Object} Bookmark
 * @property {string} id
 * @property {string} message_id
 * @property {string} conversation_id
 * @property {string} [label]
 * @property {string} [message_content]
 * @property {string} created_at
 */

/**
 * @typedef {Object} Reminder
 * @property {string} id
 * @property {string} message_id
 * @property {string} conversation_id
 * @property {string} [channel_id]
 * @property {string} [preset] - one_hour, tomorrow, next_week, or custom
 * @property {number} [due_at] - epoch milliseconds
 * @property {string} [due_at_iso] - ISO-8601 due instant
 * @property {boolean} [due] - computed: due_at is at or before now
 * @property {string} [channel_name]
 * @property {string} [content_preview]
 */

/**
 * @typedef {Object} ScheduledMessage
 * @property {string} id
 * @property {string} content
 * @property {number} scheduled_at
 * @property {string} channel_id
 */

/**
 * @typedef {Object} ForwardTarget
 * @property {string} id
 * @property {string} name
 * @property {string} [recipient.username]
 */

/**
 * @typedef {Object} ProfileData
 * @property {string} [bio]
 * @property {string} [status]
 * @property {string} [status_emoji]
 * @property {string} [pronouns]
 * @property {string} [location]
 * @property {string} [timezone]
 * @property {Array<{platform: string, url: string}>} [social_links]
 */

/**
 * @typedef {Object} ReportData
 * @property {string} category
 * @property {string} priority
 * @property {string} reason
 * @property {string} [evidence_urls]
 * @property {string} [message_id]
 * @property {string} [channel_id]
 * @property {string} [user_id]
 */

/**
 * @typedef {Object} AuditLogEntry
 * @property {string} action_type
 * @property {string} [server_name]
 * @property {string} [created_at]
 * @property {string} [timestamp]
 */

/**
 * @typedef {Object} OnboardingPreset
 * @property {string} key
 * @property {string} name
 * @property {string} description
 */

/**
 * @typedef {Object} PushToken
 * @property {string} token
 * @property {string} [device_name]
 * @property {string} [platform]
 */

/**
 * @typedef {Object} ContextMenuItem
 * @property {string} [label]
 * @property {string} [action]
 * @property {string} [icon]
 * @property {Function} [handler]
 * @property {boolean} [separator]
 */

/**
 * @typedef {Object} ServerSettingsTabItem
 * @property {string} label
 * @property {string} action
 * @property {string} icon
 * @property {Function} handler
 */

/**
 * @typedef {Object} VoiceRecorderState
 * @property {MediaRecorder} _voiceMediaRecorder
 * @property {number} _voiceStartTime
 * @property {Blob[]} _voiceChunks
 * @property {number} _voiceTimerInterval
 */

/** @type {import('./types').VoiceRecorderState} */
export const voiceRecorderState = {
  _voiceMediaRecorder: null,
  _voiceStartTime: null,
  _voiceChunks: [],
  _voiceTimerInterval: null,
};

/** @type {import('./types').VoiceRecorderState} */
export const voiceRecorderStateDefaults = {
  _voiceMediaRecorder: null,
  _voiceStartTime: null,
  _voiceChunks: [],
  _voiceTimerInterval: null,
};