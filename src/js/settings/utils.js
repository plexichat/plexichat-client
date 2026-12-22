/**
 * Settings Module - Utility Functions
 * @module settings/utils
 */

import { writeLocalSetting } from './storage.js';
import { formatSettingsDate } from './date-format-cache.js';
// Bind the canonical escapers directly rather than reading the mutable
// `window.escapeHtml` / `window.escapeAttribute` bridges. ui/index.js installs
// those as plain writable globals; a page script or DOM clobbering that swaps
// them for identity functions before this module loads used to make every
// settings sink below an XSS vector, and the old guard could not tell because
// an identity function still satisfies `typeof === 'function'`. A module import
// is immutable and independent of load order, so these helpers are now safe
// no matter what happens to the global bridge.
import { escapeHtml, escapeAttribute } from '../ui/sanitize.js';
import { attachDismissControl, unregisterDismissibleToast } from '../ui/toast-dismiss.js';

/**
 * Escapes HTML special characters in a string
 * @param {string} text - Text to escape
 * @returns {string} Escaped text
 * @function
 * @export
 * @name settingsEscapeHtml
 */
export const settingsEscapeHtml = escapeHtml;

/**
 * Escapes HTML attribute special characters in a string
 * @param {string|number|null|undefined} value - Value to escape
 * @returns {string} Escaped value
 * @function
 * @export
 * @name settingsEscapeAttribute
 */
export const settingsEscapeAttribute = escapeAttribute;

// `type` is interpolated into the toast's class list, so it must come from a
// fixed allowlist. An untrusted value containing spaces could otherwise tack
// arbitrary classes onto the live region (UI redressing — e.g. `hidden` to make
// an error invisible, or `danger` to spoof a warning) and desync aria-live.
const TOAST_TYPES = new Set(['info', 'success', 'error', 'warning']);

// Error text can carry tokens, ids or URLs and is announced assertively. The
// old blanket 3s lifetime removed it before a screen-reader user finished
// hearing it (WCAG 2.2.1 Timing Adjustable), so keep errors on screen much
// longer, matching the canonical ui/toast.js helper.
const DEFAULT_DURATION = 3000;
const ERROR_DURATION = 8000;

// A gateway event or a burst of API errors can route through this helper many
// times at once. Without a cap the shared container grows unbounded (each node
// survives ~3.3s), stalling the DOM until the browser becomes unresponsive.
// Track only nodes created here so a coexisting manager's nodes are untouched,
// and keep only the newest few one-shot toasts (matching ui/toast.js).
const MAX_LIVE_TOASTS = 8;
const liveToasts = [];

function dismissEntry(entry) {
    // Bump the token so a pending auto-dismiss callback cannot act again.
    entry.token = (entry.token || 0) + 1;
    const idx = liveToasts.indexOf(entry);
    if (idx === -1) return false;
    liveToasts.splice(idx, 1);
    if (entry.fadeTimer !== null) clearTimeout(entry.fadeTimer);
    unregisterDismissibleToast(entry.element);
    entry.element.style.opacity = '0';
    entry.fadeTimer = setTimeout(() => entry.element.remove(), 300);
    return true;
}

function scheduleDismiss(entry) {
    // A toast the user is interacting with must not vanish out from under
    // them: auto-dismissing while its close button has focus strands keyboard
    // focus on a removed node and hides the message mid-read (WCAG 2.2.1).
    // A dedupe repeat also re-enters here, so this guard keeps a paused toast
    // from being re-armed by a second identical message.
    if (entry.paused) return;
    // A token (not a timer id) invalidates a superseded callback. Fake timers
    // reuse ids after reset(), so clearing a stale id can cancel a live timer.
    const token = (entry.token || 0) + 1;
    entry.token = token;
    const lifetime = entry.type === 'error' ? ERROR_DURATION : DEFAULT_DURATION;
    entry.timer = setTimeout(() => {
        if (entry.token !== token) return; // superseded by a newer occurrence
        dismissEntry(entry);
    }, lifetime);
}

/**
 * Shows a toast notification
 * @param {string} message - Message to display
 * @param {string} [type='info'] - Toast type (info, success, error, warning)
 * @function
 * @export
 * @name showToast
 */
export function showToast(message, type = 'info') {
    const safeType = TOAST_TYPES.has(type) ? type : 'info';

    // A retry loop or an event burst can surface the same failure repeatedly.
    // Every call used to append another assertive node, so screen readers
    // re-announced the identical error. Collapse a live duplicate and restart
    // its read window from the latest occurrence.
    const duplicate = liveToasts.find(
        (entry) => entry.message === message && entry.type === safeType,
    );
    if (duplicate) {
        // Mirror the canonical ui/toast.js helper (70867614): a live region
        // speaks only when its text changes, so a bare timer restart makes a
        // second "Saved" / "Copied!" a silent no-op. Flip a zero-width space
        // to force a fresh polite re-announcement. Error floods stay deduped
        // and silent, since repeating an assertive error would storm AT.
        if (safeType !== 'error' && duplicate.messageEl) {
            duplicate.announceFlip = !duplicate.announceFlip;
            duplicate.messageEl.textContent = `${duplicate.message}${duplicate.announceFlip ? '\u200b' : ''}`;
        }
        scheduleDismiss(duplicate);
        return;
    }

    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    // Retire the oldest tracked toasts before adding a new one. Only toasts
    // created here are in `liveToasts`, so other surfaces' nodes are left alone.
    // A toast the user is interacting with is never evicted: hover/focus has
    // already paused its clock (and may hold keyboard focus on its close
    // button), so removing it would hide the message mid-read and strand
    // focus on <body> (WCAG 2.2.1 / 2.4.3), matching ui/toast.js. Overflow is
    // bounded by the interaction sources and drains when they end; entries a
    // page teardown disconnected are stale, not protected, and go first.
    while (liveToasts.length >= MAX_LIVE_TOASTS) {
        const idx = liveToasts.findIndex(
            (entry) => !entry.paused || !entry.element.isConnected,
        );
        if (idx === -1) break;
        const [oldest] = liveToasts.splice(idx, 1);
        // Invalidate the pending timer by token rather than clearTimeout:
        // a stale id can alias a live timer under fake timers. The old
        // callback becomes a harmless no-op and the node goes now.
        oldest.token = (oldest.token || 0) + 1;
        unregisterDismissibleToast(oldest.element);
        oldest.element.remove();
    }

    const toast = document.createElement('div');
    toast.className = `toast ${safeType}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', safeType === 'error' ? 'assertive' : 'polite');
    // The message is always a text node; never route it through an HTML sink.
    // The empty close button keeps textContent equal to the announced message.
    const messageEl = document.createElement('span');
    messageEl.className = 'pcx-toast-message';
    messageEl.textContent = message;
    toast.appendChild(messageEl);
    const entry = { element: toast, messageEl, message, type: safeType, token: 0, timer: null, fadeTimer: null, paused: false };
    attachDismissControl(toast, () => dismissEntry(entry));

    // Pause the auto-dismiss clock while the toast is hovered or contains
    // focus, matching ui/toast.js, toast-manager.js and toast-center.js.
    // Without this the settings surface removed a toast (and its focused
    // close button) on a fixed timer mid-interaction. Track the two sources
    // separately so mouseleave cannot resume the clock while focus is still
    // inside (or vice versa); resume with a fresh full delay.
    let focusInside = false;
    let pointerInside = false;
    const refreshPause = () => {
        const shouldPause = focusInside || pointerInside;
        if (entry.paused === shouldPause) return;
        entry.paused = shouldPause;
        if (shouldPause) {
            // Invalidate the pending callback by token instead of clearTimeout
            // (see scheduleDismiss for why timer ids are not trusted here).
            entry.token = (entry.token || 0) + 1;
            entry.timer = null;
        } else {
            scheduleDismiss(entry);
        }
    };
    toast.addEventListener('focusin', () => { focusInside = true; refreshPause(); });
    toast.addEventListener('focusout', (event) => {
        if (event.relatedTarget && toast.contains(event.relatedTarget)) return;
        focusInside = false;
        refreshPause();
    });
    toast.addEventListener('mouseenter', () => { pointerInside = true; refreshPause(); });
    toast.addEventListener('mouseleave', () => { pointerInside = false; refreshPause(); });

    liveToasts.push(entry);
    container.appendChild(toast);
    scheduleDismiss(entry);
}

/**
 * Formats a timestamp for display
 * @param {number|string} timestamp - Unix timestamp (seconds or milliseconds)
 * @returns {string} Formatted date string
 * @function
 * @export
 * @name formatDate
 */
export function formatDate(timestamp) {
    if (!timestamp) return 'Unknown';
    let ts = timestamp;
    if (ts < 946684800000) {
        ts = ts * 1000;
    }
    const date = new Date(ts);
    if (date.getFullYear() < 2000) {
        return 'Unknown';
    }
    return formatSettingsDate(date);
}

/**
 * Parses a user agent string to extract browser and OS
 * @param {string} ua - User agent string
 * @returns {string|null} Formatted browser/OS string or null if unknown
 * @function
 * @export
 * @name parseUserAgent
 */
export function parseUserAgent(ua) {
    if (!ua) return null;

    let browser = 'Unknown Browser';
    let os = 'Unknown OS';

    if (ua.includes('Firefox')) browser = 'Firefox';
    else if (ua.includes('Edg/') || ua.includes('Edge/')) browser = 'Edge';
    else if (ua.includes('OPR/') || ua.includes('Opera')) browser = 'Opera';
    else if (ua.includes('Chrome') || ua.includes('CriOS')) browser = 'Chrome';
    else if (ua.includes('Safari')) browser = 'Safari';
    else if (ua.includes('MSIE') || ua.includes('Trident/')) browser = 'Internet Explorer';
    else if (ua.includes('curl')) browser = 'curl';
    else if (ua.includes('python-requests') || ua.includes('Python')) browser = 'Python';
    else if (ua.includes('PostmanRuntime')) browser = 'Postman';

    if (ua.includes('Windows NT 10') || ua.includes('Windows NT 11')) os = 'Windows';
    else if (ua.includes('Windows')) os = 'Windows';
    else if (ua.includes('Mac OS X') || ua.includes('Macintosh')) os = 'macOS';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad') || ua.includes('iOS')) os = 'iOS';
    else if (ua.includes('Linux')) os = 'Linux';
    else if (ua.includes('CrOS')) os = 'Chrome OS';

    if (browser === 'Unknown Browser' && os === 'Unknown OS') {
        return ua.length > 30 ? ua.substring(0, 30) + '...' : ua;
    }

    return `${browser} on ${os}`;
}

/**
 * Renders an inline loading spinner
 * @param {string} [text='Loading...'] - Loading text
 * @returns {string} HTML string
 * @function
 * @export
 * @name renderInlineLoading
 */
export function renderInlineLoading(text = 'Loading...') {
    if (typeof window !== 'undefined' && typeof window.renderInlineLoading === 'function') {
        return window.renderInlineLoading(text);
    }
    return `<span class="inline-loading"><span class="spinner"></span> ${settingsEscapeHtml(text)}</span>`;
}

/**
 * Renders a spinner for buttons
 * @param {string} [size='md'] - Spinner size (sm, md, lg)
 * @returns {string} HTML string
 * @function
 * @export
 * @name renderSpinner
 */
export function renderSpinner(size = 'md') {
    if (typeof window !== 'undefined' && typeof window.renderSpinner === 'function') {
        return window.renderSpinner(size);
    }
    return `<span class="spinner spinner-${size}"></span>`;
}

/**
 * Sanitizes a URL for safe use in HTML attributes
 * @param {string} url - URL to sanitize
 * @returns {string} Sanitized URL
 * @function
 * @export
 * @name sanitizeUrl
 */
export function sanitizeUrl(url) {
    try {
        const u = new URL(url);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'about:blank';
        return u.toString();
    } catch {
        return 'about:blank';
    }
}

/**
 * Syncs a setting to the cloud.
 *
 * Single canonical writer: the debounced, messaging-aware implementation in
 * ui/theme.js routes messaging toggles (read receipts / typing indicators /
 * message compaction) to the validated messaging-settings API and everything
 * else through the coalescing key-value writer. All settings surfaces must
 * use this one writer so each logical setting has exactly one storage path.
 *
 * @param {string} key - Setting key
 * @param {*} value - Setting value
 * @param {number} [delay=1000] - Debounce window in ms
 * @returns {void}
 * @function
 * @export
 * @name syncSettingToCloud
 */
export { syncSettingToCloud } from '../ui/theme.js';

/**
 * Maps the server's `allow_dms_from` enum onto the binary "Allow DMs from
 * server members" checkbox.
 *
 * The checkbox's change handler maps `checked=true` to `everyone` and
 * `checked=false` to `friends` (settings/privacy/toggles.js), so only
 * `everyone` may hydrate as checked. Treating `friends` as checked as well
 * displayed a more open setting than the account actually stores, and the
 * next off/on round-trip silently widened DMs from friends-only to everyone.
 * `none` also renders unchecked: the binary control cannot express it, but it
 * must never claim to be more open than it is.
 *
 * @param {string} value - Server value: 'everyone' | 'friends' | 'none'
 * @returns {boolean} Whether the checkbox is on
 * @function
 * @export
 * @name allowDmsFromToChecked
 */
export function allowDmsFromToChecked(value) {
    return value === 'everyone';
}

/**
 * Maps the "Allow DMs from server members" checkbox back onto the server's
 * `allow_dms_from` enum. Off means friends-only, matching the UI description
 * ("When disabled, only friends can send you DMs").
 *
 * @param {boolean} checked - Checkbox state
 * @returns {'everyone'|'friends'} Server value to write
 * @function
 * @export
 * @name checkedToAllowDmsFrom
 */
export function checkedToAllowDmsFrom(checked) {
    return checked ? 'everyone' : 'friends';
}

/**
 * Applies a theme locally.
 *
 * The window bridge is the canonical ui/theme.js `applyTheme(theme,
 * syncToCloud)`: its second parameter is a CLOUD-sync flag, not this module's
 * `save` flag. Forwarding `save` there made every local apply (loading the
 * saved theme, applying the server copy) write back to the cloud and made the
 * appearance change handlers write the same key twice. Cloud writes go through
 * the canonical `syncSettingToCloud` writer instead, so this wrapper only ever
 * applies locally.
 *
 * @param {string} theme - Theme name
 * @param {boolean} [save=true] - Whether to mirror the value to localStorage
 *   when the window bridge is unavailable (the canonical bridge always
 *   persists it).
 * @function
 * @export
 * @name applyTheme
 */
export function applyTheme(theme, save = true) {
    if (typeof window.applyTheme === 'function') {
        window.applyTheme(theme);
    } else {
        document.documentElement.setAttribute('data-theme', theme);
        if (save) writeLocalSetting('plexichat-theme', theme);
    }
}

/**
 * Applies an accent color locally.
 *
 * See `applyTheme` for why the `save` flag must not be forwarded to the window
 * bridge (whose second parameter is `syncToCloud`).
 *
 * @param {string} color - Accent color hex
 * @param {boolean} [save=true] - Whether to mirror the value to localStorage
 *   when the window bridge is unavailable.
 * @function
 * @export
 * @name applyAccentColor
 */
export function applyAccentColor(color, save = true) {
    if (typeof window.applyAccentColor === 'function') {
        window.applyAccentColor(color);
    } else {
        document.documentElement.style.setProperty('--accent-color', color);
        if (save) writeLocalSetting('plexichat-accent', color);
    }
}

/**
 * Applies a layout mode locally.
 *
 * See `applyTheme` for why the `save` flag must not be forwarded to the window
 * bridge (whose second parameter is `syncToCloud`).
 *
 * @param {string} mode - Layout mode
 * @param {boolean} [save=true] - Whether to mirror the value to localStorage
 *   when the window bridge is unavailable.
 * @function
 * @export
 * @name applyLayoutMode
 */
export function applyLayoutMode(mode, save = true) {
    if (typeof window.applyLayoutMode === 'function') {
        window.applyLayoutMode(mode);
    } else {
        document.body.classList.remove('layout-next', 'layout-classic', 'layout-compact');
        document.body.classList.add(`layout-${mode}`);
        if (save) writeLocalSetting('plexichat-layout-mode', mode);
    }
}

/**
 * Renders an avatar element
 * @param {HTMLElement} element - Avatar element
 * @param {Object} user - User object
 * @function
 * @export
 * @name renderAvatar
 */
export function renderAvatar(element, user) {
    if (typeof window.renderAvatar === 'function') {
        window.renderAvatar(element, user);
    } else {
        const color = typeof window.getAvatarColor === 'function'
            ? window.getAvatarColor(user.id)
            : '#4ade80';
        element.style.background = color;
        element.style.backgroundImage = 'none';
    }
}

/**
 * Gets avatar color for a user ID
 * @param {string} userId - User ID
 * @returns {string} Color hex
 * @function
 * @export
 * @name getAvatarColor
 */
export function getAvatarColor(userId) {
    if (typeof window.getAvatarColor === 'function') {
        return window.getAvatarColor(userId);
    }
    let hash = 0;
    for (let i = 0; i < userId.length; i++) {
        hash = userId.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = hash % 360;
    return `hsl(${hue}, 70%, 45%)`;
}

export function base64urlToBuffer(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
    const binary = atob(padded);
    const buffer = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buffer[i] = binary.charCodeAt(i);
    }
    return buffer.buffer;
}

export function bufferToBase64url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// Expose the escape helper as a global bridge: the classic-script settings UI
// resolves it through the bare name (`typeof settingsEscapeHtml`).
if (typeof window !== 'undefined') {
    window.settingsEscapeHtml = settingsEscapeHtml;
}