/**
 * Friends module - main entry point
 * Re-exports all friends-related functionality
 */

// Core initialization and list rendering
export * from './lazy-qr.js';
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

    // Shared activation path for clicks and arrow keys. Re-query the live DOM
    // because the handlers below replace the original nodes with clones.
    const activateTab = (tab) => {
        document.querySelectorAll('.friend-tab').forEach(t => {
            const active = t === tab;
            t.classList.toggle('active', active);
            t.setAttribute('aria-selected', active ? 'true' : 'false');
            // Roving tabindex: only the selected tab is a document Tab stop.
            t.setAttribute('tabindex', active ? '0' : '-1');
        });
        tabContents.forEach(c => c.classList.remove('active'));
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
    };

    tabs.forEach(tab => {
        // Remove old listeners by cloning
        const newTab = tab.cloneNode(true);
        tab.parentNode.replaceChild(newTab, tab);

        newTab.addEventListener('click', () => activateTab(newTab));
    });

    // Expose the modal tabs as an ARIA tab widget. The tablist is a single Tab
    // stop: arrows move focus and activate with automatic activation, and
    // Home/End jump to the first/last tab.
    const liveTabs = Array.from(document.querySelectorAll('.friend-tab'));
    const tablist = liveTabs[0]?.parentElement;
    if (tablist) {
        tablist.setAttribute('role', 'tablist');
        tablist.setAttribute('aria-label', 'Add friend options');
    }
    tabContents.forEach(panel => panel.setAttribute('role', 'tabpanel'));
    liveTabs.forEach(tab => {
        tab.setAttribute('role', 'tab');
        tab.addEventListener('keydown', (event) => {
            const keys = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
            if (!keys.includes(event.key)) return;
            const index = liveTabs.indexOf(document.activeElement);
            if (index === -1) return;
            event.preventDefault();
            let next;
            if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = liveTabs.length - 1;
            else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                next = (index + 1) % liveTabs.length;
            } else {
                next = (index - 1 + liveTabs.length) % liveTabs.length;
            }
            const target = liveTabs[next];
            activateTab(target);
            target.focus();
        });
    });

    // Establish the initial roving tabindex / aria-selected from the tab that
    // is active in the markup (mirrors the invite modal tab widget).
    const initialTab = document.querySelector('.friend-tab.active') || liveTabs[0];
    if (initialTab) activateTab(initialTab);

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
            invalidateFriendListModel();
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
            // Nothing cached to render: flag the failure so the sidebar paints
            // a retryable error instead of the honest "nothing here" states,
            // which would read as "you have no friends".
            friendListLoadFailed = true;
            window.renderFriendsList();
            window.showToast('Failed to load relationships', 'error');
        }
        return;
    }
    // A real snapshot supersedes any earlier failure, including an empty one.
    friendListLoadFailed = false;

    const fetched = Array.isArray(result) ? result : [];
    AppState.relationships = mergeRelationshipSnapshot(
        beforeList,
        fetched,
        AppState.relationships,
    );
    await cacheRelationships(AppState.relationships);
    invalidateFriendListModel();

    // Only re-render if we are on the home screen
    if (!AppState.currentServer) {
        window.renderFriendsList();
    }
}

// M4: canonical blocked-ids source for the sidebar render path now lives with
// the derivation it belongs to; re-exported here for the public friends API.
export { getBlockedUserIds } from './lists/derive.js';

// Hard ceiling on mounted rows per sidebar section. Relationships and DM
// channels are server-controlled; without a cap a large roster mounts one DOM
// node per entry on every rebuild. Overflow is revealed through an accessible
// "Show more" button that adds one bounded chunk at a time, so total mounted
// nodes never scale with the roster size.
export const FRIEND_SECTION_ROW_CAP = 100;

/**
 * Render the friends list in the sidebar
 * @returns {void}
 */
let friendsRenderFrame = null;

// A failed REST load is not an empty roster. When getRelationships() fails
// without any cached relationships to fall back on, renderFriendsListNow()
// must offer a retry rather than the "No pending friend requests" / "No
// blocked users" empty states, which present a network failure as "no
// friends". Cleared on a successful fetch (and whenever real roster data
// arrives) so an error -> loaded transition is never treated as an unchanged
// empty list.
let friendListLoadFailed = false;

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

    // A terminal load failure is not an empty roster. Paint a retryable alert
    // before the memoized rebuild below so a failed relationships fetch is
    // never shown as "No pending friend requests" / "No blocked users". A real
    // roster (from cache, a successful fetch or a gateway event) clears the
    // failure and is rendered honestly instead.
    const hasRoster = (Array.isArray(AppState.relationships) && AppState.relationships.length > 0) ||
        (Array.isArray(AppState.dmChannels) && AppState.dmChannels.length > 0);
    if (hasRoster) friendListLoadFailed = false;
    if (friendListLoadFailed && !hasRoster) {
        if (list._friendListErrorRenderKey !== 'failed') {
            // Drop the normal fingerprint so the next successful load rebuilds
            // the strip even though the roster is still empty.
            list._friendListRenderFingerprint = null;
            list.innerHTML = '<div class="empty-state friend-list-error" role="alert"><p>Could not load friends.</p><button type="button" class="btn btn-secondary friend-list-retry" aria-label="Retry loading friends">Retry</button></div>';
            list.querySelector('.friend-list-retry')?.addEventListener('click', () => { void window.loadRelationships(); });
            list._friendListErrorRenderKey = 'failed';
        }
        return;
    }
    list._friendListErrorRenderKey = null;

    // renderFriendsList is a hot path: relationship, DM, live-update and
    // load events can all schedule it, and an unchanged roster would otherwise
    // tear down and re-append every request / blocked / DM row for nothing.
    // The mounted strip is a pure function of the derived model plus the
    // self-item state, so skip the rebuild when the fingerprint is unchanged
    // and rows are still mounted. Presence edits are applied in place by
    // handlePresenceUpdate() and never schedule a rebuild here, and every
    // structural change replaces a source entry (changing the fingerprint).
    // The key lives on the element so a rebuilt sidebar cannot reuse it, and
    // childElementCount guards an external clear.
    const renderFingerprint = deriveFriendListFingerprint(
        AppState.relationships,
        AppState.dmChannels,
        AppState.currentUser?.id || AppState.currentUser?.user_id,
    ) + '|' + String(AppState.currentUser?.username || '') +
      '|' + (AppState.currentChannel?.channel_type === 'notes' ? 'notes' : 'chat');
    if (list._friendListRenderFingerprint === renderFingerprint &&
        list.childElementCount > 0) return;
    list._friendListRenderFingerprint = renderFingerprint;

    // Clear the sidebar to prevent duplicates
    list.innerHTML = '';

    // Build the whole strip off-document and insert it once. Appending each
    // row to the live list invalidates style/layout for every row, so a
    // capped rebuild of a few hundred rows cost a few hundred mutations;
    // one fragment append makes that a single mutation regardless of size.
    const pending = document.createDocumentFragment();

    // Ensure Add Friend button exists
    const addFriendBtn = document.createElement('div');
    addFriendBtn.className = 'channel-item add-friend-btn';
    addFriendBtn.innerHTML = `
        <i class="ph ph-user-plus"></i>
        <span>Add Friend</span>
    `;
    addFriendBtn.title = 'Send a friend request';
    // The row is the only in-sidebar trigger for the Add Friend dialog, but it
    // used to be a plain <div> reachable only by pointer. Make it a labelled
    // button in the Tab order and route Enter / Space through the same
    // el.click() -> window.openModal path below. The row is never removed by
    // activation, and the modal already restores focus to its opener on close,
    // so keyboard focus is never stranded on a detached node.
    addFriendBtn.setAttribute('role', 'button');
    addFriendBtn.tabIndex = 0;
    addFriendBtn.setAttribute('aria-label', 'Add Friend');
    addFriendBtn.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        addFriendBtn.click();
    });
    addFriendBtn.addEventListener('click', () => window.openModal('add-friend-modal'));
    pending.appendChild(addFriendBtn);

    // Ensure Self Item exists (Personal Notes)
    if (AppState.currentUser) {
        const selfItem = createSelfItem();
        if (AppState.currentChannel?.channel_type === 'notes') {
            selfItem.classList.add('active');
        }
        pending.appendChild(selfItem);
    }

    // Structural derivation (self-filter, dedupe, status buckets, blocked
    // filtering and DM-only merge) is pure. It is memoized so a burst of
    // renders over the same roster reuses one model instead of re-running
    // every pass -- including the O(dm^2) DM dedupe -- on each rebuild.
    const {
        pendingIncoming,
        pendingOutgoing,
        blocked,
        directMessages,
    } = getFriendListModel(
        AppState.relationships,
        AppState.dmChannels,
        AppState.currentUser?.id || AppState.currentUser?.user_id,
    );

    // Helper to add a section. The header still reports the full count, but
    // only a bounded prefix is mounted; the rest are revealed on demand in
    // capped chunks so render work stays O(cap), not O(roster size).
    const appendSection = (title, items, createFn, announceCount = false) => {
        if (items.length > 0) {
            const header = document.createElement('div');
            header.className = 'channel-category';
            // The section count used to be a bare visual numeral ("... — 3")
            // that named nothing and was never announced when a new request
            // arrived. Render it through the pure formatter and, for the
            // request sections, expose it as a polite status region whose
            // accessible name is rewritten from the same count on every build.
            const label = friendSectionCountLabel(title, items.length);
            const headerText = document.createElement('span');
            headerText.textContent = label;
            if (announceCount) {
                headerText.setAttribute('role', 'status');
                headerText.setAttribute('aria-live', 'polite');
                headerText.setAttribute('aria-atomic', 'true');
                headerText.setAttribute('aria-label', label);
            }
            header.appendChild(headerText);
            pending.appendChild(header);

            const cap = FRIEND_SECTION_ROW_CAP;
            let shown = Math.min(items.length, cap);
            for (let i = 0; i < shown; i += 1) {
                pending.appendChild(createFn(items[i]));
            }

            if (shown < items.length) {
                const more = document.createElement('button');
                more.type = 'button';
                more.className = 'friend-section-show-more';
                const label = () => `Show ${items.length - shown} more in ${title}`;
                more.textContent = label();
                more.setAttribute('aria-label', label());
                more.addEventListener('click', () => {
                    const next = Math.min(shown + cap, items.length);
                    const fragment = document.createDocumentFragment();
                    for (let i = shown; i < next; i += 1) {
                        fragment.appendChild(createFn(items[i]));
                    }
                    list.insertBefore(fragment, more);
                    shown = next;
                    if (shown < items.length) {
                        more.textContent = label();
                        more.setAttribute('aria-label', label());
                    } else {
                        more.remove();
                    }
                });
                pending.appendChild(more);
            }
        }
    };

    appendSection(
        'Incoming Requests',
        pendingIncoming,
        createFriendRequestItem,
        true
    );
    appendSection(
        'Outgoing Requests',
        pendingOutgoing,
        createOutgoingRequestItem,
        true
    );

    // An empty pending-request list used to render no Requests section at all,
    // leaving that area blank with no explanation. Show a localizable
    // empty-state message so "no pending requests" is distinguishable from
    // "still loading". It is built from this render's own request slices and
    // appended after the full clear above, so an account/roster switch can
    // never leave another list's message (or stale request rows) behind.
    if (pendingIncoming.length === 0 && pendingOutgoing.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No pending friend requests. Requests will appear here.';
        pending.appendChild(empty);
    }

    // Merge active DM conversations (may include non-friends) with friends.
    // Users with a blocked or pending relationship must never surface as
    // clickable DM entries (M4: blocked ids filtered before render).
    appendSection('Direct Messages', directMessages, createFriendItem);
    appendSection(
        'Blocked',
        blocked,
        createBlockedItem
    );

    // An empty block list used to render no "Blocked" section at all, leaving
    // that list blank with no explanation. Show a localizable empty-state
    // message so "nobody blocked" is distinguishable from "still loading".
    // It is built from this render's own `blocked` slice and appended after the
    // full clear above, so an account/roster switch can never leave another
    // list's message behind.
    if (blocked.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No blocked users. Blocked users will appear here.';
        pending.appendChild(empty);
    }

    list.appendChild(pending);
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
            invalidateFriendListModel();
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
import { friendSectionCountLabel } from './section-count-label.js';
import { deriveFriendListFingerprint, getFriendListModel, invalidateFriendListModel } from './lists/derive.js';
import { QRScanner, generateFriendQRCode } from './lazy-qr.js';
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