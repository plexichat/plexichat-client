/**
 * Profile module - main entry point
 *
 * User profile viewing and user-info loading for the friends module.
 */

import { blockUser } from '../actions/blocking.js';
import { removeFriend } from '../actions/friendship.js';
import { acceptFriendRequest, declineFriendRequest, cancelFriendRequest } from '../actions/requests.js';
import { unblockUser } from '../actions/blocking.js';
import { openDM } from '../actions/dm.js';
import { showReportUserModal } from '../context-menu.js';
import { formatStatusText } from '../events/index.js';
import { safePresence } from '../lists/render-safety.js';
import { syncProfilePronouns } from '../../profile-pronouns.js';
import { syncProfileAccent } from '../../profile-accent.js';
import {
    startProfileLocalTimeRefresh,
    stopProfileLocalTimeRefresh,
} from '../../profile-local-time.js';
import { initProfilePrivateNote } from './private-note.js';

/**
 * Load user info (username/avatar) into a list element
 * @param {string|number} userId - User ID
 * @param {HTMLElement} element - List item element to enrich
 */
export async function loadUserInfo(userId, element) {
    let user = await window.getCachedUser(userId);

    if (!user) {
        const result = await PlexiAPI.getUser(userId);
        if (!result.error) {
            user = result;
            await window.cacheUser(user);
        }
    }

    if (user) {
        const nameEl = element.querySelector('.friend-name');
        const avatarEl = element.querySelector('.friend-avatar');

        if (nameEl) nameEl.textContent = user.username;
        if (avatarEl) window.renderAvatar(avatarEl, user);
    }
}

/**
 * Show the user profile modal for a user
 * @param {string|number} userId - User ID
 */
export async function showUserProfile(userId) {
    const modal = document.getElementById('user-profile-modal');
    if (!modal) return;

    // The modal element is reused and every open runs its own async loads.
    // A response for the previously viewed user can resolve after a newer
    // profile has painted; its writes used to clobber the newer name, id,
    // actions, presence and local-time refresh, and a stale failure closed
    // the modal that now showed the newer user. Only the newest open applies.
    const generation = (modal._profileLoadGeneration =
        (modal._profileLoadGeneration || 0) + 1);
    const isStale = () => generation !== modal._profileLoadGeneration;

    window.openModal('user-profile-modal');

    const usernameEl = document.getElementById('profile-username');
    const userIdEl = document.getElementById('profile-user-id');
    const avatarEl = document.getElementById('profile-avatar');
    const presenceDotEl = document.getElementById('profile-presence-dot');
    const statusEl = document.getElementById('profile-status');
    const createdAtEl = document.getElementById('profile-created-at');
    const actionsEl = document.getElementById('profile-actions');
    const pronounsEl = document.getElementById('profile-pronouns');
    const localTimeEl = document.getElementById('profile-local-time');

    // Clear the previous user's pronouns up front: the modal element is
    // reused across opens, and a stale value must never show while loading.
    syncProfilePronouns(pronounsEl, null);
    // Same reuse hazard (and timer leak) for the local-time line.
    stopProfileLocalTimeRefresh(localTimeEl);
    if (localTimeEl) localTimeEl.textContent = '';
    // Same reuse hazard for the accent ring: clear the previous user's
    // accent before the async profile GET resolves.
    syncProfileAccent(avatarEl, null);
    if (usernameEl) usernameEl.innerHTML = window.renderInlineLoading('Loading profile...');
    if (userIdEl) userIdEl.textContent = '';
    if (statusEl) statusEl.textContent = '';
    if (createdAtEl) createdAtEl.textContent = '';
    if (actionsEl) actionsEl.innerHTML = '';
    if (avatarEl) {
        avatarEl.style.backgroundImage = '';
        avatarEl.style.background = '#5865f2';
    }
    if (presenceDotEl) presenceDotEl.className = 'profile-presence-dot offline';

    // Private note section (other users only; hidden for self inside).
    // Fire-and-forget: it loads/saves independently and never fails the
    // profile render.
    void initProfilePrivateNote(userId);

    try {
        const user = await PlexiAPI.getUser(userId);
        if (isStale()) return;
        if (user.error) {
            window.showToast('Failed to load user profile', 'error');
            window.closeModal('user-profile-modal');
            return;
        }

        const presence = await PlexiAPI.getPresence(userId);
        if (isStale()) return;

        // Pronouns ride on the visibility-projected profile GET (the public
        // user payload has none). A missing/failing fetch paints nothing
        // rather than failing the whole modal, so it stays best-effort here
        // unlike the getUser/getPresence loads above.
        let userProfile = null;
        try {
            if (typeof PlexiAPI.getUserProfile === 'function') {
                const profileResult = await PlexiAPI.getUserProfile(userId);
                if (!profileResult?.error) userProfile = profileResult;
            }
        } catch {
            userProfile = null;
        }
        if (isStale()) return;
        syncProfilePronouns(pronounsEl, userProfile);
        syncProfileAccent(avatarEl, userProfile);
        startProfileLocalTimeRefresh(localTimeEl, userProfile);

        if (usernameEl) usernameEl.textContent = user.username || 'Unknown User';
        if (userIdEl) userIdEl.textContent = `ID: ${user.id}`;

        if (avatarEl) {
            window.renderAvatar(avatarEl, user, true);
        }

        // Presence is server-controlled: whitelist it before it reaches a
        // class name, matching the sidebar list builders (render-safety.js).
        const status = safePresence(presence?.status);
        if (presenceDotEl) presenceDotEl.className = `profile-presence-dot ${status}`;
        if (statusEl) {
            const statusText = formatStatusText(status, presence?.custom_status, presence?.custom_emoji);
            statusEl.textContent = statusText;
            statusEl.className = `profile-status ${status}`;
        }

        if (createdAtEl && user.created_at) {
            // created_at is Unix milliseconds, but it may arrive as a
            // digit-only string (new Date('1704067200000') is Invalid Date)
            // or as legacy seconds, so normalize before rendering.
            let createdAt = user.created_at;
            if (typeof createdAt === 'string' && /^\d+$/.test(createdAt)) {
                createdAt = Number(createdAt);
            }
            const timestamp = createdAt < 10000000000 ? createdAt * 1000 : createdAt;
            const date = new Date(timestamp);
            createdAtEl.textContent = date.toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });
        }

        if (actionsEl) {
            const isSelf = String(userId) === String(AppState.currentUser?.id);
            const relationship = AppState.relationships.find(r => String(r.user_id) === String(userId));

            if (isSelf) {
                actionsEl.innerHTML = '<span class="profile-self-label">This is you!</span>';
            } else if (relationship?.status === 'friend') {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-dm-btn">Send Message</button>
                    <button class="btn btn-danger" id="profile-remove-btn">Remove Friend</button>
                    <button class="btn btn-secondary btn-sm" id="profile-report-btn" style="margin-top: 8px;">Report User</button>
                `;
                document.getElementById('profile-dm-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    openDM(userId);
                });
                document.getElementById('profile-remove-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    removeFriend(userId);
                });
                document.getElementById('profile-report-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    showReportUserModal(userId, user.username);
                });
            } else if (relationship?.status === 'pending_incoming') {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-accept-btn">Accept Request</button>
                    <button class="btn btn-secondary" id="profile-decline-btn">Decline</button>
                `;
                document.getElementById('profile-accept-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    acceptFriendRequest(userId);
                });
                document.getElementById('profile-decline-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    declineFriendRequest(userId);
                });
            } else if (relationship?.status === 'pending_outgoing') {
                actionsEl.innerHTML = `
                    <button class="btn btn-secondary" id="profile-cancel-btn">Cancel Request</button>
                `;
                document.getElementById('profile-cancel-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    cancelFriendRequest(userId);
                });
            } else if (relationship?.status === 'blocked') {
                actionsEl.innerHTML = `
                    <button class="btn btn-secondary" id="profile-unblock-btn">Unblock</button>
                `;
                document.getElementById('profile-unblock-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    unblockUser(userId);
                });
            } else {
                actionsEl.innerHTML = `
                    <button class="btn btn-primary" id="profile-add-btn">Add Friend</button>
                    <button class="btn btn-danger" id="profile-block-btn">Block</button>
                    <button class="btn btn-secondary btn-sm" id="profile-report-btn" style="margin-top: 8px;">Report User</button>
                `;
                document.getElementById('profile-add-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    window.sendFriendRequest(userId);
                });
                document.getElementById('profile-block-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    blockUser(userId);
                });
                document.getElementById('profile-report-btn')?.addEventListener('click', () => {
                    window.closeModal('user-profile-modal');
                    showReportUserModal(userId, user.username);
                });
            }
        }
    } catch (err) {
        // A failure of an open that has already been superseded says nothing
        // about the profile now on screen: do not toast or close it.
        if (isStale()) return;
        console.error('Error loading user profile:', err);
        window.showToast('Failed to load user profile', 'error');
        window.closeModal('user-profile-modal');
    }
}
