/**
 * Friends module - main entry point
 * Re-exports all friends-related functionality
 */

// Core initialization and list rendering
export * from './qr.js';
export * from './lists/index.js';
export * from './notes/index.js';
export * from './actions/index.js';
export * from './profile/index.js';
export * from './events/index.js';
export * from './context-menu.js';
export * from './types.js';

/**
 * Initialize friend modal tabs
 */
export function initFriendModalTabs() {
    const tabs = document.querySelectorAll('.friend-tab');
    const tabContents = document.querySelectorAll('.friend-tab-content');

    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tabContents.forEach(c => c.classList.remove('active'));

            tab.classList.add('active');
            const tabId = tab.dataset.tab;

            if (tabId === 'search') {
                document.getElementById('friend-search-tab')?.classList.add('active');
                QRScanner.stop();
            } else if (tabId === 'scan') {
                document.getElementById('friend-scan-tab')?.classList.add('active');
            } else if (tabId === 'qr') {
                document.getElementById('friend-qr-tab')?.classList.add('active');
                generateFriendQRCode();
                QRScanner.stop();
            }
        });
    });

    // Initialize QR scanner buttons
    document.getElementById('start-qr-scanner')?.addEventListener('click', () => QRScanner.start());
    document.getElementById('stop-qr-scanner')?.addEventListener('click', () => QRScanner.stop());
}

/**
 * Load relationships from cache and server
 * @returns {Promise<void>}
 */
export async function loadRelationships() {
    // Load from cache first if not already populated
    if (AppState.relationships.length === 0) {
        const cached = await window.getCachedRelationships();
        if (cached.length > 0) {
            AppState.relationships = cached;
            // If we are currently on the home screen, render them immediately
            if (!AppState.currentServer) {
                window.renderFriendsList();
            }
        }
    }

    // F3: snapshot the pre-fetch list so gateway RELATIONSHIP_ADD/REMOVE
    // events that land while the HTTP snapshot is in flight are replayed
    // over it instead of being clobbered by the stale snapshot. The copy is
    // essential: mergeRelationshipSnapshot() detects WS-touched entries by
    // OBJECT IDENTITY, and handleRelationshipAdd() mutates the live array in
    // place during the await below. Aliasing it made beforeList contain the
    // WS change at merge time, so the event was silently dropped.
    const beforeList = AppState.relationships.slice();

    const result = await PlexiAPI.getRelationships();
    if (result.error) {
        if (AppState.relationships.length === 0) {
            window.showToast('Failed to load relationships', 'error');
        }
        return;
    }

    const fetched = Array.isArray(result) ? result : [];
    AppState.relationships = mergeRelationshipSnapshot(
        beforeList,
        fetched,
        AppState.relationships,
    );
    await cacheRelationships(AppState.relationships);

    // Only re-render if we are on the home screen
    if (!AppState.currentServer) {
        window.renderFriendsList();
    }
}

/**
 * M4: canonical blocked-ids source for the sidebar render path. Blocks live
 * in the relationships store (`status === 'blocked'`); no separate loaded
 * block-list exists in this module, so derive the set here and filter DM
 * entries against it before render.
 * @param {Array<Object>} relationships - Relationship entries.
 * @returns {Set<string>} Blocked user ids as strings.
 */
export function getBlockedUserIds(relationships) {
    const ids = new Set();
    for (const r of Array.isArray(relationships) ? relationships : []) {
        if (r?.status === 'blocked' && r.user_id !== undefined && r.user_id !== null) {
            ids.add(String(r.user_id));
        }
    }
    return ids;
}

/**
 * Render the friends list in the sidebar
 * @returns {void}
 */
let friendsRenderFrame = null;

export function renderFriendsList() {
    // Relationship, presence and live-update events can arrive in bursts;
    // coalesce them into one rebuild per frame.
    if (friendsRenderFrame !== null) return;
    friendsRenderFrame = requestAnimationFrame(() => {
        friendsRenderFrame = null;
        renderFriendsListNow();
    });
}

function renderFriendsListNow() {
    const list = document.getElementById('channel-list');
    if (!list) return;

    // Clear the sidebar to prevent duplicates
    list.innerHTML = '';

    // Ensure Add Friend button exists
    const addFriendBtn = document.createElement('div');
    addFriendBtn.className = 'channel-item add-friend-btn';
    addFriendBtn.innerHTML = `
        <i class="ph ph-user-plus"></i>
        <span>Add Friend</span>
    `;
    addFriendBtn.title = 'Send a friend request';
    addFriendBtn.addEventListener('click', () => window.openModal('add-friend-modal'));
    list.appendChild(addFriendBtn);

    // Ensure Self Item exists (Personal Notes)
    if (AppState.currentUser) {
        const selfItem = createSelfItem();
        if (AppState.currentChannel?.channel_type === 'notes') {
            selfItem.classList.add('active');
        }
        list.appendChild(selfItem);
    }

    // Filter and Deduplicate Relationships
    const otherRelationships = AppState.relationships.filter(r => String(r.user_id) !== String(AppState.currentUser?.id || AppState.currentUser?.user_id));
    const seenUserIds = new Set();
    const uniqueRelationships = otherRelationships.filter(r => {
        const uid = String(r.user_id);
        if (seenUserIds.has(uid)) return false;
        seenUserIds.add(uid);
        return true;
    });

    // Group by status
    const pendingIncoming = uniqueRelationships.filter(r => r.status === 'pending_incoming');
    const pendingOutgoing = uniqueRelationships.filter(r => r.status === 'pending_outgoing');
    const friends = uniqueRelationships.filter(r => r.status === 'friend');
    const blocked = uniqueRelationships.filter(r => r.status === 'blocked');

    // Helper to add a section
    const appendSection = (title, items, createFn) => {
        if (items.length > 0) {
            const header = document.createElement('div');
            header.className = 'channel-category';
            header.innerHTML = `<span>${window.escapeHtml(title)} — ${items.length}</span>`;
            list.appendChild(header);

            items.forEach(item => {
                list.appendChild(createFn(item));
            });
        }
    };

    appendSection(
        'Incoming Requests',
        pendingIncoming,
        createFriendRequestItem
    );
    appendSection(
        'Outgoing Requests',
        pendingOutgoing,
        createOutgoingRequestItem
    );
    // Merge active DM conversations (may include non-friends) with friends.
    // Users with a blocked or pending relationship must never surface as
    // clickable DM entries (M4: blocked ids filtered before render).
    const blockedIds = getBlockedUserIds(AppState.relationships);
    const friendUserIds = new Set(friends.map(f => String(f.user_id)));
    const hiddenUserIds = new Set(
        [...pendingIncoming, ...pendingOutgoing].map(r => String(r.user_id))
    );
    for (const id of blockedIds) hiddenUserIds.add(id);
    // Defense in depth: a stale duplicate 'friend' row for an id that also
    // has a 'blocked' row must not leak into the DM section via the merge.
    const visibleFriends = friends.filter(f => !blockedIds.has(String(f.user_id)));
    const dmOnly = [];
    (AppState.dmChannels || []).forEach(ch => {
        const rid = ch.recipient?.id || ch.recipient_id;
        if (!rid) return;
        const uid = String(rid);
        if (uid === String(AppState.currentUser?.id || AppState.currentUser?.user_id)) return;
        if (friendUserIds.has(uid)) return;
        if (hiddenUserIds.has(uid)) return;
        if (dmOnly.some(d => String(d.user_id) === uid)) return;
        dmOnly.push({
            user_id: rid,
            username: ch.recipient?.username,
            status: 'dm',
            channel_id: ch.id,
        });
    });

    appendSection('Direct Messages', [...visibleFriends, ...dmOnly], createFriendItem);
    appendSection(
        'Blocked',
        blocked,
        createBlockedItem
    );
}

/**
 * Load friends list (relationships + DM channels)
 * @returns {Promise<void>}
 */
export async function loadFriendsList() {
    await Promise.all([window.loadRelationships(), loadDMChannels()]);
    window.renderFriendsList();
}

/**
 * Load DM channels from the server
 * @returns {Promise<void>}
 */
export async function loadDMChannels() {
    try {
        const result = await PlexiAPI.getDMChannels();
        if (Array.isArray(result)) {
            AppState.dmChannels = result;
        }
    } catch {
        // Non-fatal: sidebar still renders from relationships
    }
}

// Initialize friend modal tabs on DOM ready
document.addEventListener('DOMContentLoaded', () => {
    initFriendModalTabs();
});

// Export window globals for backward compatibility
if (typeof window !== 'undefined') {
    window.loadRelationships = loadRelationships;
    window.loadFriendsList = loadFriendsList;
    // Preserve the legacy Promise-returning global adapters while using the
    // statically imported implementations that Vite can graph correctly.
    window.sendFriendRequest = async (...args) => sendFriendRequest(...args);
    window.renderFriendsList = renderFriendsList;
    window.openDM = openDM;
    window.showUserProfile = showUserProfile;
    window.showReportUserModal = showReportUserModal;
    window.sendPersonalNote = async (...args) => sendPersonalNote(...args);
    window.handleRelationshipAdd = async (...args) => handleRelationshipAdd(...args);
    window.handleRelationshipRemove = async (...args) => handleRelationshipRemove(...args);
    window.handlePresenceUpdate = async (...args) => handlePresenceUpdate(...args);
    window.updateFriendPresence = async (...args) => updateFriendPresence(...args);
}

// Import dependencies (external modules state, api, ui are exposed as window globals)
import { mergeRelationshipSnapshot } from './merge-snapshot.js';
import { QRScanner, generateFriendQRCode } from './qr.js';
import { createSelfItem } from './lists/self.js';
import { createFriendItem, createFriendRequestItem, createOutgoingRequestItem, createBlockedItem } from './lists/index.js';
import { openDM } from './actions/dm.js';
import { showUserProfile } from './profile/index.js';
import { showReportUserModal } from './context-menu.js';
import { sendFriendRequest } from './actions/requests.js';
import { sendPersonalNote } from './notes/cloud.js';
import {
    handleRelationshipAdd,
    handleRelationshipRemove,
    handlePresenceUpdate,
    updateFriendPresence,
} from './events/index.js';