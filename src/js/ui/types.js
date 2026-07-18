/**
 * @typedef {Object} ToastOptions
 * @property {string} [type='info'] - Toast type: 'info', 'success', 'error', 'warning'
 */

/**
 * @typedef {Object} LoadingOptions
 * @property {string} [variant='orbital'] - Spinner variant: 'orbital', 'dots', 'morph', 'sweep'
 * @property {string} [size='md'] - Spinner size: 'sm', 'md', 'lg'
 */

/**
 * @typedef {Object} ContextMenuItem
 * @property {string} [action] - Action identifier
 * @property {string} [label] - Display label
 * @property {string} [icon] - Phosphor icon name
 * @property {string} [iconClass] - Additional icon CSS classes
 * @property {boolean} [danger] - Whether item is destructive
 * @property {boolean} [separator] - Whether item is a separator
 * @property {boolean} [loading] - Whether item shows loading state
 * @property {Function} [handler] - Click handler
 */

/**
 * @typedef {Object} EmojiCategory
 * @property {string} name - Category name
 * @property {string[]} emojis - Array of emoji characters
 */

/**
 * @typedef {Object} ServerEmoji
 * @property {string} id - Emoji ID
 * @property {string} name - Emoji name
 * @property {string} url - Emoji image URL
 * @property {boolean} available - Whether emoji is available
 */

/**
 * @typedef {Object} Sticker
 * @property {string} id - Sticker ID
 * @property {string} name - Sticker name
 * @property {string} url - Sticker image URL
 */

/**
 * @typedef {Object} StickerPack
 * @property {string} id - Pack ID
 * @property {string} name - Pack name
 * @property {Sticker[]} stickers - Array of stickers
 */

/**
 * @typedef {Object} PlexiChatCapabilities
 * @property {Object} avatars
 * @property {string[]} avatars.default_colors - Default avatar colors
 */

/**
 * @typedef {Object} User
 * @property {string|number} id - User ID
 * @property {string} [username] - Username
 * @property {string} [display_name] - Display name
 * @property {string} [avatar] - Avatar hash/URL
 */

/**
 * @typedef {Object} Server
 * @property {string|number} id - Server ID
 * @property {string} name - Server name
 * @property {string} [icon] - Icon hash/URL
 */

/**
 * @typedef {Object} AvatarRenderOptions
 * @property {boolean} [showInitials=true] - Whether to show initials as fallback
 */

/**
 * @typedef {Object} LoadingOptions
 * @property {string} [variant='orbital'] - Spinner variant
 * @property {string} [size='md'] - Spinner size
 */

/**
 * @typedef {Object} ModalOptions
 * @property {boolean} [persistent=false] - Whether modal persists on overlay click
 * @property {boolean} [persistent=false] - Whether modal persists on escape key
 */

/**
 * @typedef {Object} TranscriptExportOptions
 * @property {string} format - Export format: 'html', 'json', 'txt'
 * @property {string} [from_date] - ISO date string
 * @property {string} [to_date] - ISO date string
 */

/**
 * @typedef {Object} TranscriptExportResult
 * @property {string} status - 'ready', 'pending', 'failed'
 * @property {string} [file_url] - Download URL when ready
 * @property {number} [message_count] - Number of messages
 * @property {Object} [error] - Error object if failed
 */

/**
 * @typedef {Object} CloudSettings
 * @property {string} [theme] - Theme name
 * @property {string} [accent_color] - Accent color hex
 * @property {string} [font_size] - Base font size in px
 * @property {boolean} [compact_mode] - Compact mode enabled
 * @property {boolean} [always_show_timestamps] - Show timestamps
 * @property {boolean} [collapsible_sidebar] - Sidebar collapsible
 * @property {string} [layout_mode] - Layout mode
 * @property {boolean} [sidebar_collapsed] - Sidebar collapsed state
 * @property {string} [default_dm_behavior] - Default DM behavior
 * @property {string} [fixed_dm_id] - Fixed DM channel ID
 * @property {string} [last_dm_id] - Last DM channel ID
 * @property {string} [last_channel_id] - Last channel ID
 */

/**
 * @typedef {Object} MessagingSettings
 * @property {boolean} read_receipts_enabled - Read receipts enabled
 * @property {boolean} typing_indicators_enabled - Typing indicators enabled
 * @property {boolean} compact_messages_enabled - Compact messages enabled
 */

/**
 * @typedef {Object} TranscriptExportParams
 * @property {string} format - Export format
 * @property {string} [from_date] - From date ISO string
 * @property {string} [to_date] - To date ISO string
 */

/**
 * @typedef {Object} ModalElement
 * @property {string} id - Modal element ID
 * @property {HTMLElement} element - Modal DOM element
 * @property {Function} close - Close function
 * @property {Function} open - Open function
 */

/**
 * @typedef {Object} EmojiPickerOptions
 * @property {Function} callback - Callback when emoji selected
 * @property {string} [serverId] - Server ID for server emojis
 * @property {number} x - X position
 * @property {number} y - Y position
 */

/**
 * @typedef {Object} StickerPickerOptions
 * @property {Function} callback - Callback when sticker selected
 * @property {string} [serverId] - Server ID for server stickers
 * @property {number} x - X position
 * @property {number} y - Y position
 */

/**
 * @typedef {Object} ToastMessage
 * @property {string} message - Message text
 * @property {string} [type='info'] - Toast type
 */

/**
 * @typedef {Object} LoadingMessage
 * @property {string} msg - Message text
 * @property {number} weight - Weight for random selection
 */

/**
 * @typedef {Object} SkeletonOptions
 * @property {number} [count=5] - Number of skeleton items
 */

/**
 * @typedef {Object} ModalElement
 * @property {HTMLElement} element - Modal DOM element
 * @property {string} id - Modal ID
 */

/**
 * @typedef {Object} TranscriptExportModalElements
 * @property {HTMLElement} modal - Modal element
 * @property {HTMLElement} progress - Progress element
 * @property {HTMLElement} error - Error element
 * @property {HTMLElement} success - Success element
 * @property {HTMLElement} actions - Actions element
 * @property {HTMLElement} format - Format select
 * @property {HTMLElement} fromDate - From date input
 * @property {HTMLElement} toDate - To date input
 * @property {HTMLElement} downloadLink - Download link
 * @property {HTMLElement} submitBtn - Submit button
 * @property {HTMLElement} artifactManifest - Artifact manifest element
 */