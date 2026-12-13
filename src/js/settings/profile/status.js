/**
 * Settings Module - Profile Status
 * @module settings/profile/status
 */

import { currentUser } from '../state.js';
import { writeLocalSetting } from '../storage.js';
import { PlexiAPI } from '../../api.js';

/**
 * Handles the custom status form submission
 * @param {Event} e - Submit event
 * @async
 * @function
 * @export
 * @name handleStatusSubmit
 */
export async function handleStatusSubmit(e) {
    e.preventDefault();

    const form = e.target;
    const submitBtn = form?.querySelector?.('button[type="submit"]');
    if (submitBtn?.disabled) return;
    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
        // Keep the same node so focus is never moved or lost mid-request.
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = 'Saving…';
    }
    form?.setAttribute?.('aria-busy', 'true');

    const customStatus = document.getElementById('custom-status')?.value.trim();
    const customEmoji = document.getElementById('custom-emoji')?.value.trim();
    const customStatusExpiry = document.getElementById('custom-status-expiry')?.value || null;
    const status = document.getElementById('presence-status')?.value || 'online';

    try {
        // A missing input is null ("leave unchanged"); an empty input is ''
        // ("clear"). Collapsing both to null made clearing a custom status a
        // no-op on the server.
        const result = await PlexiAPI.updatePresence(
            status,
            customStatus ?? null,
            customEmoji ?? null,
            customStatusExpiry
        );
        if (result.error) {
            window.showToast('Failed to update status: ' + result.error.message, 'error');
            return;
        }

        // Persist the preferred status only once the server has accepted it.
        // Writing it before the request (as this handler used to) left the
        // rejected choice in 'plexichat-connected-status', so reopening
        // settings / the user panel showed a status that was never saved.
        writeLocalSetting('plexichat-connected-status', status);

        if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
            WebSocketManager.updatePresence(
                status,
                customStatus ?? null,
                customEmoji ?? null,
                customStatusExpiry
            );
        }

        window.showToast('Status updated!', 'success');
    } catch (err) {
        // PlexiAPI.request throws on a network/fetch failure (it only resolves
        // with `{error}` for HTTP responses). Without this catch a dropped
        // connection left the user with no feedback at all.
        window.showToast('Failed to update status: ' + (err?.message || String(err)), 'error');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            if (originalLabel !== undefined) submitBtn.textContent = originalLabel;
        }
        form?.removeAttribute?.('aria-busy');
    }
}

/**
 * Handles the presence form submission
 * @param {Event} e - Submit event
 * @async
 * @function
 * @export
 * @name handlePresenceSubmit
 */
export async function handlePresenceSubmit(e) {
    e.preventDefault();

    const status = document.getElementById('presence-status')?.value;
    if (!status) return;

    const form = e.target;
    const submitBtn = form?.querySelector?.('button[type="submit"]');
    if (submitBtn?.disabled) return;
    const originalLabel = submitBtn?.textContent;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = 'Saving…';
    }
    form?.setAttribute?.('aria-busy', 'true');

    try {
        const result = await PlexiAPI.updatePresence(status);
        if (result.error) {
            window.showToast('Failed to update presence: ' + result.error.message, 'error');
            return;
        }

        // Persist only after the server accepts the change (see
        // handleStatusSubmit): a failed save must not become the status
        // shown on the next open.
        writeLocalSetting('plexichat-connected-status', status);

        if (typeof WebSocketManager !== 'undefined' && WebSocketManager.isConnected?.()) {
            WebSocketManager.updatePresence(status);
        }

        window.showToast('Presence updated! This will be your default status when connected.', 'success');
    } catch (err) {
        // Mirror handleStatusSubmit: a thrown network error must not vanish
        // with an unhandled rejection and no visible feedback.
        window.showToast('Failed to update presence: ' + (err?.message || String(err)), 'error');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            if (originalLabel !== undefined) submitBtn.textContent = originalLabel;
        }
        form?.removeAttribute?.('aria-busy');
    }
}

/**
 * Copies the user ID to clipboard
 * @function
 * @export
 * @name copyUserId
 */
export function copyUserId() {
    if (currentUser?.id) {
        // Was a bare `navigator.clipboard.writeText` call followed by an
        // unconditional success toast: on a plain-http origin the write
        // rejects and the user was told it had worked.
        window.copyToClipboard(String(currentUser.id), 'User ID copied!');
    }
}