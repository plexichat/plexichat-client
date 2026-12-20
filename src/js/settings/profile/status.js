/**
 * Settings Module - Profile Status
 * @module settings/profile/status
 */

import { currentUser } from '../state.js';
import { writeLocalSetting } from '../storage.js';
import { PlexiAPI } from '../../api.js';

/**
 * Identity of the account that owns this tab's settings form. Captured when an
 * awaited save starts and compared when it settles: a same-tab account switch
 * reuses this module, so a continuation from the previous account must not
 * write the new account's gateway presence or its persisted status.
 * The settings page keeps its identity in settings/state.js, the main app in
 * AppState, and the reconciled marker covers a fresh boot; all are consulted
 * so the guard works on either page. Returns '' when no identity is known, so
 * anonymous callers still settle normally.
 * @returns {string}
 */
function accountScope() {
    try {
        const state = globalThis.AppState || globalThis.window?.AppState;
        const marker = globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        const id = state?.currentUser?.id ?? currentUser?.id ?? marker;
        return id == null ? '' : String(id);
    } catch {
        return '';
    }
}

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
    // Pin the form's owner before the request: the continuation below updates
    // the gateway and the stored preference, both shared by whichever account
    // is signed in when it settles.
    const ownerAccountId = accountScope();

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
        // The account changed while the save was in flight. The request itself
        // was sent with the previous account's credentials, but the gateway
        // socket and the stored status now belong to the new account: applying
        // this continuation would set the new account's presence to the old
        // one's choice (and leak its custom status text). Drop it.
        if (ownerAccountId !== accountScope()) return;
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
        // A failure from the previous account's request is not the new
        // account's problem either: its toast would be attributed to a save
        // this account never made.
        if (ownerAccountId !== accountScope()) return;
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

    // Same owner pin as handleStatusSubmit: the presence write and the stored
    // preference must not land on an account that did not submit this form.
    const ownerAccountId = accountScope();

    try {
        const result = await PlexiAPI.updatePresence(status);
        if (ownerAccountId !== accountScope()) return;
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
        if (ownerAccountId !== accountScope()) return;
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