/**
 * Settings Sessions Module
 * Session tracking, device lists, logout-all, and passkey management.
 * Extracted from settings.js
 */
import { getSessionListModel } from '../../settings/session-list-derive.js';
import { renderSessionsList, sessionRowsRenderKey } from '../../settings/sessions/render-dedup.js';

/**
 * Formats a passkey's creation timestamp for display. The API serves
 * ``created_at`` in Unix milliseconds; a value below the millisecond epoch
 * boundary is read as seconds so a legacy response still renders correctly
 * instead of landing in the year ~55,000.
 * @param {number|string|null} createdAt
 * @returns {string}
 */
function formatPasskeyCreatedAt(createdAt) {
    const value = Number(createdAt);
    if (!Number.isFinite(value) || value <= 0) return 'Unknown';
    const ms = value < 10000000000 ? value * 1000 : value;
    return new Date(ms).toLocaleDateString();
}

async function loadSessions() {
    const result = await PlexiAPI.getSessions();
    const container = document.getElementById('sessions-list');

    if (result.error) {
        if (container) renderSessionsList(container, 'error', () => '<p>Unable to load sessions.</p>');
        return;
    }

    const sessions = Array.isArray(result) ? result : [];

    if (!container) return;

    if (sessions.length === 0) {
        renderSessionsList(container, 'empty', () => '<p>No active sessions found.</p>');
        return;
    }

    if (!container.dataset.revokeHandlerBound) {
        container.addEventListener('click', (event) => {
            const button = event.target.closest('.revoke-session-btn');
            if (!button) return;
            revokeSession(button.dataset.sessionId);
        });
        container.dataset.revokeHandlerBound = 'true';
    }

    // The pure row derivation is shared with the canonical settings page
    // through a bounded, fingerprint-keyed memo; the full DOM rebuild is now
    // deduped by a JSON key held on the element itself. Escaping stays local to
    // this module so no window-global bridge is trusted here.
    const { rows } = getSessionListModel(sessions);
    renderSessionsList(container, sessionRowsRenderKey(rows), () => rows.map(row => {
        const isCurrent = row.isCurrent;
        return `
            <div class="session-item ${isCurrent ? 'current' : ''}" data-session-id="${escapeAttr(row.id)}">
                <div class="session-info">
                    <div class="session-device">${escapeHtmlStr(row.deviceName)}${isCurrent ? ' (Current)' : ''}</div>
                    <div class="session-details">
                        <span>IP: ${escapeHtmlStr(row.ipText)}</span>
                        <span>Last active: ${row.lastActiveText}</span>
                    </div>
                </div>
                ${!isCurrent ? `<button class="btn btn-small btn-danger revoke-session-btn" type="button" data-session-id="${escapeAttr(row.id)}">Revoke</button>` : ''}
            </div>
        `;
    }).join(''));
}

async function revokeSession(sessionId) {
    if (!confirm('Revoke this session? The device will be logged out.')) return;

    const result = await PlexiAPI.revokeSession(sessionId);
    if (result.error) {
        window.showToast('Failed to revoke session: ' + result.error.message, 'error');
        return;
    }

    window.showToast('Session revoked successfully.', 'success');
    await loadSessions();
}

function formatDate(timestamp) {
    if (!timestamp) return 'Unknown';
    let ts = timestamp;
    if (ts < 946684800000) {
        ts = ts * 1000;
    }
    const date = new Date(ts);
    if (date.getFullYear() < 2000) return 'Unknown';
    return date.toLocaleString();
}

function parseUserAgent(ua) {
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

// Helper escape functions for session rendering
function escapeAttr(value) {
    return String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Server-controlled fields (session IP, the user-agent-derived device name,
// passkey device name/type) are interpolated into the innerHTML templates
// above/below through this helper. Escape with this module's own DOM-free
// implementation, NOT the mutable `window.escapeHtml` bridge: that bridge is a
// plain writable global installed by ui/index.js, so a page script or DOM
// clobbering can replace it with an identity function and turn every template
// into a stored-XSS sink. The old code guarded on the bare `escapeHtml` global
// but then called `window.escapeHtml`, so a clobbered bridge slipped straight
// through the guard. The `textContent -> innerHTML` fallback was also weaker
// than the real escaper (it left quotes intact); escape all five HTML-significant
// characters here so the result is safe in both text and attribute contexts.
function escapeHtmlStr(text) {
    return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Passkey management
let currentPasskeys = [];

function base64urlToBuffer(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + (4 - base64.length % 4) % 4, '=');
    const binary = atob(padded);
    const buffer = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        buffer[i] = binary.charCodeAt(i);
    }
    return buffer.buffer;
}

function bufferToBase64url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/**
 * Paints the terminal passkey load failure with a Retry control (see the
 * mirrored helper in settings/security/passkeys.js). Without it the error copy
 * was a dead end, so a transient failure could only be retried by leaving
 * Settings and coming back. The control re-runs this load in place and
 * disables itself while the request is in flight; a repeated failure moves
 * focus to the fresh Retry instead of dropping the keyboard user on <body>.
 *
 * @param {HTMLElement} passkeyList - The #passkey-list container
 */
function renderPasskeyLoadError(passkeyList) {
    passkeyList.innerHTML = '<p class="text-danger">Failed to load passkeys.</p><button type="button" class="btn btn-secondary passkey-list-retry" aria-label="Retry loading passkeys">Retry</button>';
    passkeyList.querySelector('.passkey-list-retry')?.addEventListener('click', async (event) => {
        const retry = event.currentTarget;
        if (retry.disabled) return;
        retry.disabled = true;
        retry.setAttribute('aria-busy', 'true');
        await loadPasskeys();
        const next = passkeyList.querySelector('.passkey-list-retry');
        if (next && typeof next.focus === 'function') next.focus();
    });
}

async function loadPasskeys() {
    const passkeyList = document.getElementById('passkey-list');
    if (!passkeyList) return;

    if (!window.PublicKeyCredential) {
        passkeyList.innerHTML = '<p class="text-muted">Passkeys are not supported in this browser.</p>';
        return;
    }

    try {
        const passkeys = await PlexiAPI.listPasskeys();
        // PlexiAPI resolves with {error} rather than throwing, and that object
        // is truthy: `passkeys || []` kept it, so a refused load published the
        // error object as currentPasskeys -- the list the rename and revoke
        // flows search -- and then rendered "No passkeys registered yet." once
        // `.map` threw. Report the refusal and leave the state alone instead.
        if (!Array.isArray(passkeys)) {
            renderPasskeyLoadError(passkeyList);
            return;
        }
        currentPasskeys = passkeys;

        if (currentPasskeys.length === 0) {
            passkeyList.innerHTML = '<p class="text-muted">No passkeys registered yet.</p>';
            return;
        }

        passkeyList.innerHTML = currentPasskeys.map(pk => `
            <div class="passkey-item" data-id="${escapeAttr(pk.id)}">
                <div class="passkey-info">
                    <div class="passkey-icon"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d="M12 1C8.13 1 5 4.13 5 8c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-3.26c1.81-1.27 3-3.36 3-5.74 0-3.87-3.13-7-7-7zm0 11c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3z"/></svg></div>
                    <div class="passkey-details">
                        <span class="passkey-name">${escapeHtmlStr(pk.device_name || 'Unknown Device')}</span>
                        <span class="passkey-meta">${escapeHtmlStr(pk.device_type || 'Passkey')} • Added ${formatPasskeyCreatedAt(pk.created_at)}</span>
                    </div>
                </div>
                <div class="passkey-actions">
                    <button class="btn btn-small btn-icon rename-passkey-btn" title="Rename" aria-label="Rename" data-id="${escapeAttr(pk.id)}"><svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button>
                    <button class="btn btn-small btn-icon btn-danger revoke-passkey-btn" title="Remove" aria-label="Remove" data-id="${escapeAttr(pk.id)}"><svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button>
                </div>
            </div>
        `).join('');

        document.querySelectorAll('.revoke-passkey-btn').forEach(btn => {
            btn.addEventListener('click', () => revokePasskey(btn.dataset.id));
        });
        document.querySelectorAll('.rename-passkey-btn').forEach(btn => {
            btn.addEventListener('click', () => renamePasskey(btn.dataset.id));
        });
    } catch {
        renderPasskeyLoadError(passkeyList);
    }
}

async function revokePasskey(passkeyId) {
    if (!confirm('Are you sure you want to remove this passkey?')) return;
    try {
        const result = await PlexiAPI.revokePasskey(passkeyId);
        if (result.error) throw new Error(result.error.message);
        await loadPasskeys();
        window.showToast('Passkey removed', 'success');
    } catch (err) {
        window.showToast('Failed to remove passkey: ' + err.message, 'error');
    }
}

async function renamePasskey(passkeyId) {
    // Normalize with String(): ids arrive as decimal strings from the API
    // and as dataset strings from the DOM, and loose equality would silently
    // coerce a 64-bit snowflake through Number and miss the match.
    const passkey = currentPasskeys.find(pk => String(pk.id) === String(passkeyId));
    if (!passkey) return;
    const newName = prompt('Enter a new name:', passkey.device_name);
    if (!newName || newName.trim() === passkey.device_name) return;
    try {
        const result = await PlexiAPI.renamePasskey(passkeyId, newName.trim());
        if (result.error) throw new Error(result.error.message);
        await loadPasskeys();
        window.showToast('Passkey renamed', 'success');
    } catch (err) {
        window.showToast('Failed to rename passkey: ' + err.message, 'error');
    }
}

// Attach to window for backward compatibility
window.loadSessions = loadSessions;
window.revokeSession = revokeSession;
window.formatDate = formatDate;
window.parseUserAgent = parseUserAgent;
window.loadPasskeys = loadPasskeys;
window.revokePasskey = revokePasskey;
window.renamePasskey = renamePasskey;
window.base64urlToBuffer = base64urlToBuffer;
window.bufferToBase64url = bufferToBase64url;

// ES module exports
export { loadSessions, revokeSession, formatDate, parseUserAgent,
    loadPasskeys, revokePasskey, renamePasskey,
    base64urlToBuffer, bufferToBase64url, currentPasskeys };
