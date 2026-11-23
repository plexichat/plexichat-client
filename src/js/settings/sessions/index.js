/**
 * Settings Module - Sessions Index
 * @module settings/sessions
 */

import { settingsEscapeHtml, settingsEscapeAttribute } from '../utils.js';
import { PlexiAPI } from '../../api.js';
import { getSessionListModel } from '../session-list-derive.js';
import { renderSessionsList, sessionRowsRenderKey } from './render-dedup.js';

/**
 * Loads active sessions
 * @async
 * @function
 * @export
 * @name loadSessions
 */
export async function loadSessions() {
    const container = document.getElementById('sessions-list');

    const result = await PlexiAPI.getSessions();

    if (result.error) {
        renderSessionsList(container, 'error', () => '<p>Unable to load sessions.</p>');
        return;
    }

    const sessions = Array.isArray(result) ? result : [];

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

    // Derive the pure row model once per unique list, then skip the whole
    // rebuild (including escaping/template assembly) when the derived rows are
    // unchanged. The key lives on the element, so a different user's list or a
    // replaced element can never reuse another render's markup.
    const { rows } = getSessionListModel(sessions);
    renderSessionsList(container, sessionRowsRenderKey(rows), () => rows.map(row => {
        const isCurrent = row.isCurrent;
        return `
            <div class="session-item ${isCurrent ? 'current' : ''}" data-session-id="${settingsEscapeAttribute(row.id)}">
                <div class="session-info">
                    <div class="session-device">${settingsEscapeHtml(row.deviceName)}${isCurrent ? ' (Current)' : ''}</div>
                    <div class="session-details">
                        <span>IP: ${settingsEscapeHtml(row.ipText)}</span>
                        <span>Last active: ${row.lastActiveText}</span>
                    </div>
                </div>
                ${!isCurrent ? `<button class="btn btn-small btn-danger revoke-session-btn" type="button" data-session-id="${settingsEscapeAttribute(row.id)}">Revoke</button>` : ''}
            </div>
        `;
    }).join(''));
}

/**
 * Revokes a session
 * @async
 * @function
 * @export
 * @name revokeSession
 */
export async function revokeSession(sessionId) {
    if (!confirm('Revoke this session? The device will be logged out.')) return;

    const btn = document.querySelector(`.revoke-session-btn[data-session-id="${window.escapeCssSelector(sessionId)}"]`);
    if (btn) { btn.disabled = true; btn.innerHTML = window.renderSpinner('sm'); }

    try {
        const result = await PlexiAPI.revokeSession(sessionId);
        if (result.error) {
            window.showToast('Failed to revoke session: ' + result.error.message, 'error');
            return;
        }

        window.showToast('Session revoked successfully.', 'success');
        await loadSessions();
    } catch (err) {
        // A fetch failure rejects instead of returning {error}; without this
        // the spinner silently resets and the user never learns the revoke
        // did not go through.
        window.showToast('Failed to revoke session: ' + (err?.message || 'network error'), 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.originalText || 'Revoke'; }
    }
}

/**
 * Revokes all other sessions
 * @async
 * @function
 * @export
 * @name revokeAllSessions
 */
export async function revokeAllSessions() {
    if (!confirm('Revoke all other sessions? All other devices will be logged out.')) return;

    try {
        const result = await PlexiAPI.request('POST', '/auth/sessions/revoke-all', { except_current: true });
        if (result.error) {
            window.showToast('Failed to revoke sessions: ' + result.error.message, 'error');
            return;
        }

        window.showToast('All other sessions revoked.', 'success');
        await loadSessions();
    } catch (err) {
        // Fetch failures throw rather than resolving to {error}; surface them
        // instead of leaving the revoke-all action silently unsuccessful.
        window.showToast('Failed to revoke sessions: ' + (err?.message || 'network error'), 'error');
    }
}

/**
 * Sets up the revoke all sessions button
 * @function
 * @export
 * @name setupRevokeAllSessions
 */
export function setupRevokeAllSessions() {
    document.getElementById('revoke-all-sessions-btn')?.addEventListener('click', revokeAllSessions);
}