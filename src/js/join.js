/**
 * Plexichat Join System - Client Support
 * 
 * This module provides client-side support for the Join system:
 * - Display Joined server indicators
 * - Show remote users in member lists
 * - Handle cross-instance messaging UI
 * - Join indicator badges
 */

import {
  joinHeaderLabel,
  syncJoinHeaderCount,
} from './join-header-count-aria.js';
import {
  joinedMembersLabel,
  normalizeJoinMemberCount,
  syncJoinedMembersCount,
} from './join-member-count-aria.js';

/**
 * Scheme allow-list for remote-user media URLs (mirrors the
 * MessageRenderer._normalizeMediaUrl pattern). Returns '' when the URL is
 * unsafe so callers can fall back to a default asset.
 */
function joinSafeMediaUrl(url) {
    if (!url) return '';
    const trimmed = String(url).trim();
    const lower = trimmed.toLowerCase();
    // Reject protocol-relative URLs explicitly: "/" is in the allow list and
    // "//host/path".startsWith("/") is true, so without this guard
    // "//evil.example/x" survived to an <img src> and loaded an off-site
    // resource (leaking the viewer's IP to a remote instance). Mirrors
    // MessageRenderer._normalizeMediaUrl.
    //
    // A browser's URL parser treats a backslash as a forward slash for
    // http(s), so "/\host", "\/host" and "\\host" open the same off-site
    // authority as "//host" — reject a leading pair drawn from both
    // separators, not just "//". (Same rule as
    // plexiscribe/collaboration.js::isSafeUrl.)
    // The WHATWG URL parser strips ASCII control characters *before* it
    // resolves a URL. The separator guard above only inspects the first two
    // code units, so `"/\t/evil.example/x.png"` looks like a safe relative
    // path here yet the browser resolves it as the protocol-relative authority
    // `//evil.example/x.png` and loads the avatar from the remote instance.
    // Legitimate avatar URLs never contain raw control characters, so reject
    // them outright — the same rule sanitizeUrl(), suite/shared/url-guard and
    // MessageParser._isSafeUrl already apply. Char-code checks avoid a
    // no-control-regex lint failure.
    for (let i = 0; i < trimmed.length; i += 1) {
        const code = trimmed.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) return '';
    }
    if (/^[/\\][/\\]/.test(trimmed)) return '';
    const allowed = ['http:', 'https:', '/'];
    if (!allowed.some((scheme) => lower.startsWith(scheme))) return '';
    return trimmed;
}

/**
 * Encode a federated id for use as ONE URL path segment.
 *
 * Join ids / request ids come from remote instances (`/Join/list`,
 * `Join_request` websocket events) and are untrusted. Interpolating them raw
 * into a template URL let a hostile id rewrite the request path with `..`,
 * `/`, `?` or `#`: an id like `../../../auth/sessions/revoke-all?` turned an
 * innocuous "Approve"/"Break" click into a credentialed POST to a different
 * endpoint (a confused-deputy CSRF). Encoding keeps the id inside its own
 * path segment while preserving legitimate ids verbatim after server decode.
 */
const JOIN_PATH_ESCAPES = {
    '/': '%2F',
    '\\': '%5C',
    '?': '%3F',
    '#': '%23',
};

function joinPathSegment(value) {
    const text = String(value ?? '');
    if (text === '.') return '%2E';
    // Escape only characters that can change URL structure: '/', '\\', '?',
    // '#', control chars, and runs of two or more dots (a `../` dot-segment).
    // A single dot inside an id is harmless and stays unchanged. Char-code
    // checks avoid a `no-control-regex` lint failure.
    let out = '';
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        const code = text.charCodeAt(i);
        if (code < 0x20 || code === 0x7f) {
            out += encodeURIComponent(ch);
        } else if (ch === '.' && text[i + 1] === '.') {
            while (i < text.length && text[i] === '.') {
                out += '%2E';
                i += 1;
            }
            i -= 1;
        } else {
            out += JOIN_PATH_ESCAPES[ch] || ch;
        }
    }
    return out;
}

// Status values style the Join panel dot via .Join-status.<state> (see
// join.css). Only the states the stylesheet knows are admitted as classes;
// anything else renders as text only, so a hostile status can neither break
// out of the class attribute nor smuggle markup into it.
const JOIN_KNOWN_STATUSES = ['active', 'pending', 'broken'];

function joinStatusClass(status) {
    const state = String(status ?? '').toLowerCase();
    return JOIN_KNOWN_STATUSES.includes(state) ? `Join-status ${state}` : 'Join-status';
}

// Federation input (the /Join/list response and Join_* gateway events) comes
// from a remote instance, so the number of distinct Join ids and federated
// user ids it can emit is not under our control. These two caches used to be
// plain unbounded Maps: a hostile or buggy peer could stream unique ids and
// grow them until the tab ran out of memory. Bound both caches and evict the
// oldest inserted entry before adding a new key (Map preserves insertion
// order). Re-setting an existing key never evicts — only genuine growth does.
const MAX_ACTIVE_JOINS = 64;
const MAX_REMOTE_USERS = 512;

function setBounded(map, key, value, cap) {
    if (!map.has(key) && map.size >= cap) {
        const oldest = map.keys().next();
        if (!oldest.done) map.delete(oldest.value);
    }
    map.set(key, value);
}

// `Join_message` / `Join_status` frames are controlled by a remote instance:
// the detail object, its `payload`, and every id inside it are untrusted.
// Object/array ids stringify to "[object Object]" and collide every peer onto
// one cache key; a numeric id blows up `.slice()` in formatRemoteUser(). Only
// scalar ids are meaningful, so coerce once here and drop everything else.
function joinSafeId(value) {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return '';
}

function joinPayload(event) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return null;
    const payload = event.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return payload;
}

// A composite key must not merge distinct remote ids. The old
// `${instance_id}:${user_id}` concatenation mapped ("a", "b:c") and ("a:b",
// "c") onto the same string, letting a hostile peer poison another user's
// cached row. JSON-encoding the pair keeps the components separable.
function joinUserKey(instanceId, userId) {
    return JSON.stringify([joinSafeId(instanceId), joinSafeId(userId)]);
}

var PlexiJoin = window.PlexiJoin || {
    // Active Joins cache
    activeJoins: new Map(),
    
    // Remote user cache (instance_id:user_id -> user_data)
    remoteUsers: new Map(),
    
    // Initialization state
    initialized: false,
    
    /**
     * Initialize Join client support
     */
    init() {
        if (this.initialized) return;
        
        console.log('[Join] Initializing client support');
        
        // Load active Joins
        this.loadJoins();
        
        // Set up WebSocket listener for Join events
        this.setupWebSocketListener();
        
        // Add Join indicators to existing UI
        this.addJoinIndicators();
        
        this.initialized = true;
    },
    
    /**
     * Load active Joins from API
     */
    async loadJoins() {
        try {
            const response = await PlexiAPI.request('/Join/list');
            if (response && response.error) {
                console.warn('[Join] Failed to load Joins:', response.error.message || response.error);
                return;
            }
            if (response && response.Joins) {
                response.Joins.forEach(Join => {
                    if (Join.status === 'active') {
                        setBounded(this.activeJoins, Join.Join_id, Join, MAX_ACTIVE_JOINS);
                    }
                });
                console.log(`[Join] Loaded ${this.activeJoins.size} active Joins`);
            }
        } catch {
            console.log('[Join] No Joins loaded (may not be licensed)');
        }
    },
    
    /**
     * Set up WebSocket listener for Join events
     */
    setupWebSocketListener() {
        // Listen for Join-related WebSocket events
        if (window.PlexiWebSocket && window.PlexiWebSocket.addEventListener) {
            window.PlexiWebSocket.addEventListener('Join_status', (event) => {
                this.handleJoinStatusUpdate(event.detail);
            });
            
            window.PlexiWebSocket.addEventListener('Join_message', (event) => {
                this.handleJoinMessage(event.detail);
            });
        }
    },
    
    /**
     * Handle Join status update from WebSocket
     */
    handleJoinStatusUpdate(data) {
        console.log('[Join] Status update:', data);
        // A malformed/hostile federated frame can omit the detail object or
        // carry object ids; never deref it blindly or cache a bogus join.
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;
        const joinId = joinSafeId(data.Join_id);
        const remoteId = joinSafeId(data.remote_instance_id);

        switch (data.type) {
            case 'Join_created':
                if (!joinId) return;
                setBounded(this.activeJoins, joinId, data, MAX_ACTIVE_JOINS);
                this.showJoinNotification(`Join established with ${remoteId}`);
                break;
            case 'Join_broken':
                if (!joinId) return;
                this.activeJoins.delete(joinId);
                this.showJoinNotification(`Join with ${remoteId} has been broken`);
                break;
            case 'Join_request':
                this.showJoinRequestNotification(data);
                break;
        }

        // Refresh UI
        this.addJoinIndicators();
    },
    
    /**
     * Handle Join message from WebSocket
     */
    handleJoinMessage(data) {
        console.log('[Join] Message received:', data);
        // Federated WS payloads are untrusted: a missing/non-object detail used
        // to throw inside this listener and abort the frame.
        if (!data || typeof data !== 'object' || Array.isArray(data)) return;

        switch (data.message_type) {
            case 'channel_message':
                this.handleRemoteMessage(data);
                break;
            case 'user_dm':
                this.handleRemoteDM(data);
                break;
            case 'typing':
                this.handleRemoteTyping(data);
                break;
            case 'presence':
                this.handleRemotePresence(data);
                break;
        }
    },
    
    /**
     * Handle channel message from remote instance
     */
    handleRemoteMessage(data) {
        const payload = joinPayload(data);
        if (!payload) return;
        const { channel_id, author, content } = payload;
        if (!author || typeof author !== 'object' || Array.isArray(author)) return;
        const instanceId = joinSafeId(payload.instance_id);
        const authorId = joinSafeId(author.id);
        if (!authorId) return;

        // Cache remote user. The federated instance/user ids are untrusted and
        // unique ids can be streamed from a hostile peer, so this insert goes
        // through the bounded setter rather than an unbounded Map.set(). The
        // composite key is collision-free and stores only scalar ids.
        const userKey = joinUserKey(instanceId, authorId);
        setBounded(this.remoteUsers, userKey, {
            ...author,
            id: authorId,
            instance_id: instanceId,
            is_remote: true
        }, MAX_REMOTE_USERS);

        // Add message to channel if currently viewing
        if (window.PlexiChannels && window.PlexiChannels.currentChannelId === channel_id) {
            window.PlexiMessages?.renderRemoteMessage({
                id: `remote_${Date.now()}`,
                author_id: authorId,
                author: this.formatRemoteUser({ ...author, id: authorId }, instanceId),
                content: content,
                created_at: Date.now(),
                is_remote: true,
                instance_id: instanceId
            });
        }
    },
    
    /**
     * Handle remote DM
     */
    handleRemoteDM(data) {
        const payload = joinPayload(data);
        if (!payload) return;
        const { author, content } = payload;
        if (!author || typeof author !== 'object' || Array.isArray(author)) return;
        const instanceId = joinSafeId(payload.instance_id);
        const username = joinSafeId(author.username) || 'Remote User';

        // Show notification
        this.showJoinNotification(`New message from ${username} (remote)`);

        // Update DM list
        if (window.PlexiFriends) {
            window.PlexiFriends.addOrUpdateDM({
                user: this.formatRemoteUser({ ...author, username }, instanceId),
                last_message: content,
                is_remote: true,
                instance_id: instanceId
            });
        }
    },
    
    /**
     * Handle remote typing indicator
     */
    handleRemoteTyping(data) {
        const payload = joinPayload(data);
        if (!payload) return;
        const channelId = payload.channel_id;
        const userId = joinSafeId(payload.user_id);
        const instanceId = joinSafeId(payload.instance_id);
        if (!userId) return;

        // Show typing indicator in channel
        if (window.PlexiTyping && window.PlexiChannels?.currentChannelId === channelId) {
            const user = this.remoteUsers.get(joinUserKey(instanceId, userId));

            window.PlexiTyping.showRemoteTyping({
                user_id: userId,
                username: user?.username || 'Remote User',
                instance_id: instanceId,
                is_remote: true
            });
        }
    },
    
    /**
     * Handle remote presence update
     */
    handleRemotePresence(data) {
        const payload = joinPayload(data);
        if (!payload) return;
        const userId = joinSafeId(payload.user_id);
        const instanceId = joinSafeId(payload.instance_id);
        if (!userId) return;

        // Update cached user presence
        const userKey = joinUserKey(instanceId, userId);
        const user = this.remoteUsers.get(userKey);
        if (user) {
            user.presence = payload.status;
            setBounded(this.remoteUsers, userKey, user, MAX_REMOTE_USERS);
        }

        // Update UI
        this.updateRemoteUserPresence(userId, instanceId, payload.status);
    },
    
    /**
     * Format remote user for display
     */
    formatRemoteUser(user, instance_id) {
        // Federated fields are untrusted: a numeric instance_id has no .slice()
        // and object ids must never survive into a cache key or markup path.
        const id = joinSafeId(user && user.id);
        const username = joinSafeId(user && user.username) || 'Remote User';
        const instance = joinSafeId(instance_id);
        return {
            ...user,
            id,
            username,
            discriminator: joinSafeId(user && user.discriminator) || '0000',
            avatar_url: user && user.avatar_url,
            is_remote: true,
            instance_id: instance,
            display_name: `${username}@${instance.slice(0, 8)}...`,
            badge: {
                type: 'Join',
                text: 'Join',
                color: '#00b894'
            }
        };
    },
    
    /**
     * Add Join indicators to UI
     */
    addJoinIndicators() {
        // The header chip is retained even after the last Join is broken:
        // resync its count/name on every roster change before the empty guard.
        const chip = document.querySelector('.app-header .Join-header-icon');
        if (chip) syncJoinHeaderCount(chip, this.activeJoins.size);
        // The Joined-members section header is retained too. Resync its painted
        // count and accessible name before the empty guard so the last-Join-
        // broken path cannot leave a stale number behind.
        const joinedSection = document.querySelector('.Joined-members-section');
        if (joinedSection) syncJoinedMembersCount(joinedSection, this.remoteUsers.size);
        if (this.activeJoins.size === 0) return;
        
        // Add Join badge to server list
        this.addJoinServerBadges();
        
        // Add Join indicator to channel member lists
        this.addJoinMemberIndicators();
        
        // Add Join icon to header
        this.addJoinHeaderIcon();
    },
    
    /**
     * Add Join badges to servers in the server list
     */
    addJoinServerBadges() {
        // Find Joined servers and add Join badge
        document.querySelectorAll('.server-item').forEach(serverEl => {
            
            // Check if this server has active Joins
            this.activeJoins.forEach(Join => {
                // This would check server mappings in a full implementation
                if (!serverEl.querySelector('.Join-badge')) {
                    const badge = document.createElement('div');
                    badge.className = 'Join-badge';
                    badge.innerHTML = '<i class="ph ph-sign-in"></i>';
                    badge.title = `Joined with ${Join.remote_instance_id}`;
                    serverEl.appendChild(badge);
                }
            });
        });
    },
    
    /**
     * Add Join indicators to member list
     */
    addJoinMemberIndicators() {
        // Add 'Joined Members' section to member list
        const memberList = document.querySelector('.member-list');
        if (!memberList) return;
        
        // The section is retained across roster changes. Resync the painted
        // count and its accessible name in place instead of returning with a
        // numeral frozen at first render (which assistive tech never heard).
        const existingSection = memberList.querySelector('.Joined-members-section');
        if (existingSection) {
            syncJoinedMembersCount(existingSection, this.remoteUsers.size);
            return;
        }
        
        // Add Joined members section
        const JoinedSection = document.createElement('div');
        JoinedSection.className = 'Joined-members-section';
        JoinedSection.innerHTML = `
            <h3 class="member-category">
                <i class="ph ph-sign-in"></i> Joined Members
                <span class="count Joined-members-count" role="status" aria-live="polite" aria-atomic="true" aria-label="${joinedMembersLabel(this.remoteUsers.size)}">${normalizeJoinMemberCount(this.remoteUsers.size)}</span>
            </h3>
            <div class="Joined-members-list"></div>
        `;
        
        memberList.appendChild(JoinedSection);
        
        // Populate Joined members
        const JoinedList = JoinedSection.querySelector('.Joined-members-list');
        this.remoteUsers.forEach((user) => {
            const memberEl = this.createRemoteMemberElement(user);
            JoinedList.appendChild(memberEl);
        });
    },
    
    /**
     * Create remote member element
     *
     * SECURITY: username / custom_status are user-controlled strings that end
     * up in the member list, so they are set via textContent (never
     * interpolated into innerHTML). The avatar URL goes through a scheme
     * allow-list (mirrors MessageRenderer._normalizeMediaUrl) so a hostile
     * javascript:/data: URL can never reach an <img src>.
     */
    createRemoteMemberElement(user) {
        const el = document.createElement('div');
        el.className = 'member-item remote-member';
        el.dataset.userId = user.id;
        el.dataset.instanceId = user.instance_id;

        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'member-avatar';
        const img = document.createElement('img');
        img.src = joinSafeMediaUrl(user.avatar_url) || '/static/img/default-avatar.png';
        img.alt = (user.username || 'Remote user') + ' avatar';
        const statusIndicator = document.createElement('div');
        statusIndicator.className =
            'status-indicator ' +
            String(user.presence || 'offline').replace(/[^a-z-]/gi, '');
        const joinIndicator = document.createElement('div');
        joinIndicator.className = 'Join-indicator';
        joinIndicator.title = 'Remote user via Join';
        avatarWrap.appendChild(img);
        avatarWrap.appendChild(statusIndicator);
        avatarWrap.appendChild(joinIndicator);

        const info = document.createElement('div');
        info.className = 'member-info';
        const name = document.createElement('div');
        name.className = 'member-name';
        name.textContent = user.username;
        const badge = document.createElement('span');
        badge.className = 'Join-badge-small';
        badge.textContent = 'Join';
        name.appendChild(badge);
        const statusLine = document.createElement('div');
        statusLine.className = 'member-status';
        statusLine.textContent = user.custom_status || 'Remote User';
        info.appendChild(name);
        info.appendChild(statusLine);

        el.appendChild(avatarWrap);
        el.appendChild(info);

        // The row is the only trigger that opens the remote user's profile,
        // but it used to be a plain <div> reachable only by pointer. Make it
        // a labelled button in the Tab order and route Enter / Space through
        // the same el.click() path below, so keyboard users reach the exact
        // profile a mouse click opens. Activation never removes this row, so
        // focus stays on the persistent opener across the modal's open/close
        // instead of being stranded on a detached node.
        el.setAttribute('role', 'button');
        el.tabIndex = 0;
        el.setAttribute('aria-label', `View profile for ${user.username || 'remote user'}`);
        el.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            el.click();
        });
        el.addEventListener('click', () => this.showRemoteUserProfile(user));

        return el;
    },
    
    /**
     * Update remote user presence in UI.
     *
     * The ids arrive over federated WS payloads and can contain any
     * characters, so they are matched against dataset properties in JS
     * instead of being interpolated into an attribute selector: a quote,
     * bracket, or backslash in an id must match nothing, never break the
     * lookup (throw) or widen it.
     */
    updateRemoteUserPresence(userId, instanceId, status) {
        const wantedUser = String(userId ?? '');
        const wantedInstance = String(instanceId ?? '');
        // Walk the NodeList directly and stop at the first match. The old
        // `[...querySelectorAll(...)]` materialised an array of EVERY member
        // row on every federated presence event (a presence burst can fire
        // dozens of these per second), then scanned it — an O(rows) allocation
        // even when the target row is first. `for...of` over the live NodeList
        // keeps the exact dataset-equality semantics (ids are compared as JS
        // strings, never interpolated into a selector, so quotes/brackets in a
        // federated id still match nothing dangerous) and breaks at the match.
        let memberEl = null;
        for (const el of document.querySelectorAll('.member-item')) {
            if (el.dataset.userId === wantedUser && el.dataset.instanceId === wantedInstance) {
                memberEl = el;
                break;
            }
        }
        
        if (memberEl) {
            const indicator = memberEl.querySelector('.status-indicator');
            if (indicator) {
                // Presence status arrives over federated WS payloads; strip
                // everything outside the [a-z-] charset (same filter used in
                // createRemoteMemberElement) before it reaches className.
                indicator.className =
                    'status-indicator ' +
                    String(status || 'offline').replace(/[^a-z-]/gi, '');
            }
        }
    },
    
    /**
     * Show remote user profile
     *
     * SECURITY: ``user`` is a federated payload. The avatar URL passes the
     * scheme allow-list, but ``joinSafeMediaUrl`` only vouches for the scheme
     * — a value like ``https://evil/x" onerror="...`` still contains quote
     * characters. Assign it through the ``img.src`` DOM property (as
     * ``createRemoteMemberElement`` does) instead of interpolating it into
     * the modal markup, so it can never break out of the attribute and
     * inject a live event handler.
     */
    showRemoteUserProfile(user) {
        // Create modal for remote user profile
        const modal = document.createElement('div');
        modal.className = 'modal remote-user-profile';
        modal.innerHTML = `
            <div class="modal-backdrop"></div>
            <div class="modal-content modal-content-has-body">
                <div class="modal-header modal-header-has-close">
                    <div class="user-banner Joined"></div>
                    <div class="user-avatar-large">
                        <img alt="Remote user profile photo">
                        <div class="Join-badge-overlay" title="Joined User">
                            <i class="ph ph-sign-in"></i>
                        </div>
                    </div>
                    <button class="modal-close" aria-label="Close remote user profile" title="Close remote user profile">&times;</button>
                </div>
                <div class="modal-body">
                    <h2></h2>
                    <div class="remote-badge">
                        <i class="ph ph-sign-in"></i> Joined User from <span class="remote-instance-id"></span>...
                    </div>
                    <div class="user-actions">
                        <button class="btn btn-primary" type="button">
                            <i class="ph ph-chat-text"></i> Send Message
                        </button>
                    </div>
                </div>
            </div>
        `;

        // Remember the trigger before focus moves into the modal: removing the
        // modal also removes its focused Close button, which would otherwise
        // leave keyboard focus on <body> instead of the opening member row.
        const activeBeforeProfile = typeof document.activeElement !== 'undefined'
            ? document.activeElement : null;
        const profileOpener = activeBeforeProfile && activeBeforeProfile !== document.body
            && activeBeforeProfile !== document.documentElement ? activeBeforeProfile : null;

        document.body.appendChild(modal);

        // The federated member row that opens this profile sits far from
        // this body-appended modal in the Tab order. Land focus on the Close
        // control so keyboard users can read the profile and dismiss it
        // without a long Tab tour back through the member list.
        modal.querySelector('.modal-close')?.focus?.();

        // SECURITY: the avatar URL is federated input. Set it via the DOM
        // property, never an interpolated HTML attribute — see the method
        // docstring.
        modal.querySelector('.user-avatar-large img').src =
            joinSafeMediaUrl(user.avatar_url) || '/static/img/default-avatar.png';

        // Username and instance_id are user-controlled (federated WS
        // payloads): both are set as text, never interpolated into markup.
        modal.querySelector('.modal-body h2').textContent = user.username;
        modal.querySelector('.remote-instance-id').textContent =
            String(user.instance_id || '').slice(0, 12);

        // SECURITY: no inline onclick handler — user.id / user.instance_id
        // from remote payloads must never pass through an HTML attribute.
        // The button handler closes over the parsed user object instead.
        modal
            .querySelector('.user-actions .btn-primary')
            .addEventListener('click', () => {
                this.startRemoteDM(user.id, user.instance_id);
            });

        const closeProfile = () => {
            modal.remove();
            // The Close control held focus while the modal was open; removing it
            // would otherwise drop focus to <body>. Hand focus back to the
            // member row that opened this profile when it is still in the DOM.
            if (profileOpener && document.contains(profileOpener)
                && typeof profileOpener.focus === 'function') {
                profileOpener.focus();
            }
        };

        // Close on backdrop click
        modal.querySelector('.modal-backdrop').addEventListener('click', closeProfile);

        modal.querySelector('.modal-close').addEventListener('click', closeProfile);
    },
    
    /**
     * Start DM with remote user
     */
    async startRemoteDM(userId, instanceId) {
        console.log(`[Join] Starting DM with remote user ${userId}@${instanceId}`);
        
        // Find the Join for this instance
        let targetJoin = null;
        this.activeJoins.forEach(Join => {
            if (Join.remote_instance_id === instanceId) {
                targetJoin = Join;
            }
        });
        
        if (!targetJoin) {
            alert('No active Join found for this user\'s instance');
            return;
        }
        
        // Create or open DM conversation
        if (window.PlexiFriends) {
            window.PlexiFriends.openOrCreateDM({
                user_id: userId,
                instance_id: instanceId,
                Join_id: targetJoin.Join_id,
                is_remote: true
            });
        }
    },
    
    /**
     * Send message through Join
     */
    async sendJoinMessage(JoinId, channelId, content) {
        try {
            const response = await PlexiAPI.request(`/Join/${joinPathSegment(JoinId)}/message`, {
                method: 'POST',
                body: JSON.stringify({
                    message_type: 'channel_message',
                    payload: {
                        channel_id: channelId,
                        content: content,
                        author_id: window.AppState?.currentUser?.id
                    }
                })
            });

            if (response && response.error) {
                const message = response.error.message || 'Join message rejected';
                console.error('[Join] Failed to send message:', message);
                throw new Error(message);
            }

            return response;
        } catch (err) {
            console.error('[Join] Failed to send message:', err);
            throw err;
        }
    },
    
    /**
     * Show Join notification
     */
    showJoinNotification(message) {
        if (window.PlexiNotifications) {
            window.PlexiNotifications.show({
                title: 'Join',
                message: message,
                type: 'info',
                icon: 'Join'
            });
        } else {
            console.log('[Join] Notification:', message);
        }
    },
    
    /**
     * Show Join request notification.
     *
     * SECURITY: remote_instance_id and request_id are federated input from
     * the requesting instance. The instance id is set as text, and the
     * buttons close over the raw request id via listeners — no inline
     * onclick attributes, so a quote-breaking id reaches fetch(), never
     * markup (same pattern as showRemoteUserProfile).
     */
    showJoinRequestNotification(data) {
        const notification = document.createElement('div');
        notification.className = 'Join-request-notification';

        const content = document.createElement('div');
        content.className = 'notification-content';

        const icon = document.createElement('div');
        icon.className = 'notification-icon';
        icon.innerHTML = '<i class="ph ph-sign-in"></i>';

        const text = document.createElement('div');
        text.className = 'notification-text';
        const heading = document.createElement('h4');
        heading.textContent = 'Join Request';
        const paragraph = document.createElement('p');
        paragraph.textContent = `${data.remote_instance_id} wants to establish a Join`;
        text.appendChild(heading);
        text.appendChild(paragraph);

        const actions = document.createElement('div');
        actions.className = 'notification-actions';
        const approveButton = document.createElement('button');
        approveButton.className = 'btn btn-success';
        approveButton.textContent = 'Approve';
        approveButton.addEventListener('click', () => {
            this.approveRequest(data.request_id);
        });
        const rejectButton = document.createElement('button');
        rejectButton.className = 'btn btn-danger';
        rejectButton.textContent = 'Reject';
        rejectButton.addEventListener('click', () => {
            this.rejectRequest(data.request_id);
        });
        actions.appendChild(approveButton);
        actions.appendChild(rejectButton);

        content.appendChild(icon);
        content.appendChild(text);
        content.appendChild(actions);
        notification.appendChild(content);

        document.body.appendChild(notification);

        // Auto-remove after 30 seconds
        setTimeout(() => notification.remove(), 30000);
    },
    
    /**
     * Approve Join request
     */
    async approveRequest(requestId) {
        try {
            const response = await PlexiAPI.request(`/Join/${joinPathSegment(requestId)}/approve`, {
                method: 'POST',
                body: JSON.stringify({
                    selected_servers: [] // Would be populated from UI
                })
            });

            if (response && response.error) {
                console.error('[Join] Failed to approve request:', response.error.message || response.error);
                alert('Failed to approve Join request' + (response.error.message ? `: ${response.error.message}` : ''));
                return;
            }

            this.showJoinNotification('Join request approved');
            this.loadJoins(); // Reload Joins
        } catch (err) {
            console.error('[Join] Failed to approve request:', err);
            alert('Failed to approve Join request');
        }
    },

    /**
     * Reject Join request
     */
    async rejectRequest(requestId) {
        try {
            const response = await PlexiAPI.request(`/Join/${joinPathSegment(requestId)}/reject`, {
                method: 'POST'
            });

            if (response && response.error) {
                console.error('[Join] Failed to reject request:', response.error.message || response.error);
                alert('Failed to reject Join request' + (response.error.message ? `: ${response.error.message}` : ''));
                return;
            }

            this.showJoinNotification('Join request rejected');
        } catch (err) {
            console.error('[Join] Failed to reject request:', err);
            alert('Failed to reject Join request');
        }
    },
    
    /**
     * Add Join header icon
     */
    addJoinHeaderIcon() {
        const header = document.querySelector('.app-header');
        if (!header) return;

        // The chip is a retained node: addJoinIndicators() runs on every
        // roster change, so an existing icon is refreshed in place instead
        // of bailing out with a stale count and a stale accessible name.
        const existing = header.querySelector('.Join-header-icon');
        if (existing) {
            syncJoinHeaderCount(existing, this.activeJoins.size);
            return;
        }

        const icon = document.createElement('div');
        icon.className = 'Join-header-icon';
        icon.innerHTML = `
            <i class="ph ph-sign-in"></i>
            <span class="Join-count" role="status" aria-live="polite" aria-atomic="true"></span>
        `;
        
        // The active-Joins chip is a click-only <div> (cursor: pointer in
        // join.css). Keyboard and screen-reader users had no way to open the
        // Join panel from it. Make it a labelled button tab stop and route
        // Enter / Space through the exact same showJoinPanel path a pointer
        // click uses. showJoinPanel restores focus to the opener on close.
        if (!icon.hasAttribute("role")) icon.setAttribute("role", "button");
        if (!icon.hasAttribute("tabindex")) icon.setAttribute("tabindex", "0");
        if (!icon.hasAttribute("aria-label")) {
            icon.setAttribute("aria-label", joinHeaderLabel(this.activeJoins.size));
        }
        const openJoinPanel = () => this.showJoinPanel();
        icon.addEventListener("click", openJoinPanel);
        icon.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            openJoinPanel();
        });
        header.appendChild(icon);
        // One write path for the painted count, glyph title and accessible
        // name; reused by every later roster change.
        syncJoinHeaderCount(icon, this.activeJoins.size);
    },
    
    /**
     * Show Join panel.
     *
     * SECURITY: Join rows come from /Join/list (server-provided, and the
     * remote side of each Join is federated data). Every field is set as
     * text, and the action buttons close over the raw Join objects via
     * listeners — Join ids reach fetch(), never markup or attributes.
     */
    showJoinPanel() {
        const panel = document.createElement('div');
        panel.className = 'modal Join-panel';

        panel.innerHTML = `
            <div class="modal-backdrop"></div>
            <div class="modal-content modal-content-has-body">
                <div class="modal-header modal-header-has-close">
                    <h2><i class="ph ph-sign-in"></i> Join Connections</h2>
                    <button class="modal-close" type="button" aria-label="Close Join connections" title="Close Join connections">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="Join-list"></div>
                    <div class="Join-actions-footer"></div>
                </div>
            </div>
        `;

        const list = panel.querySelector('.Join-list');
        if (this.activeJoins.size === 0) {
            list.innerHTML = '<p class="empty">No active Joins</p>';
        } else {
            this.activeJoins.forEach(Join => {
                const item = document.createElement('div');
                item.className = 'Join-item';

                const info = document.createElement('div');
                info.className = 'Join-info';
                const instance = document.createElement('div');
                instance.className = 'Join-instance';
                instance.textContent = Join.remote_instance_id;
                const url = document.createElement('div');
                url.className = 'Join-url';
                url.textContent = Join.remote_url;
                const status = document.createElement('div');
                status.className = joinStatusClass(Join.status);
                status.textContent = Join.status;
                info.appendChild(instance);
                info.appendChild(url);
                info.appendChild(status);

                const actions = document.createElement('div');
                actions.className = 'Join-actions';
                const breakButton = document.createElement('button');
                breakButton.className = 'btn btn-sm btn-danger';
                breakButton.type = 'button';
                breakButton.textContent = 'Break Join';
                breakButton.addEventListener('click', () => {
                    this.breakJoin(Join.Join_id);
                });
                actions.appendChild(breakButton);

                item.appendChild(info);
                item.appendChild(actions);
                list.appendChild(item);
            });
        }

        const footer = panel.querySelector('.Join-actions-footer');
        const addButton = document.createElement('button');
        addButton.className = 'btn btn-primary';
        addButton.type = 'button';
        addButton.innerHTML = '<i class="ph ph-plus-circle"></i> Add Join';
        addButton.addEventListener('click', () => {
            this.showCreateJoinDialog();
        });
        footer.appendChild(addButton);

        document.body.appendChild(panel);

        // The header chip is the only opener. Remember whatever had focus when
        // the panel opened (the chip for both pointer and keyboard activation)
        // and return focus there on close, so Enter/Space never strands keyboard
        // users on a detached node.
        const returnFocus = document.activeElement && document.activeElement !== document.body
            ? document.activeElement
            : null;

        // The chip that opens this panel lives in the app header, before this
        // body-appended panel in DOM order, so activation left focus outside
        // the panel. Land focus on its Close control on open so keyboard users
        // can reach the connections list and dismiss the panel without a Tab
        // tour of the whole page. returnFocus (captured above) still restores
        // focus to the opener on close.
        panel.querySelector('.modal-close')?.focus?.();

        const closePanel = () => {
            panel.remove();
            if (returnFocus && returnFocus.isConnected && typeof returnFocus.focus === "function") {
                returnFocus.focus();
            }
        };
        panel.querySelector('.modal-backdrop').addEventListener('click', closePanel);
        panel.querySelector('.modal-close').addEventListener('click', closePanel);
    },
    
    /**
     * Show create Join dialog
     */
    showCreateJoinDialog() {
        const url = prompt('Enter remote instance URL:');
        if (!url) return;
        
        this.createJoin(url);
    },
    
    /**
     * Create Join request
     */
    async createJoin(remoteUrl) {
        try {
            const response = await PlexiAPI.request('/Join/request', {
                method: 'POST',
                body: JSON.stringify({ remote_url: remoteUrl })
            });

            if (response && response.error) {
                console.error('[Join] Failed to create Join:', response.error.message || response.error);
                alert('Failed to create Join' + (response.error.message ? `: ${response.error.message}` : ''));
                return;
            }

            this.showJoinNotification(`Join request sent to ${remoteUrl}`);
        } catch (err) {
            console.error('[Join] Failed to create Join:', err);
            alert('Failed to create Join: ' + err.message);
        }
    },

    /**
     * Break Join
     */
    async breakJoin(JoinId) {
        if (!confirm('Are you sure you want to break this Join?')) return;

        try {
            const response = await PlexiAPI.request(`/Join/${joinPathSegment(JoinId)}/break`, {
                method: 'POST'
            });

            if (response && response.error) {
                console.error('[Join] Failed to break Join:', response.error.message || response.error);
                alert('Failed to break Join' + (response.error.message ? `: ${response.error.message}` : ''));
                return;
            }

            this.activeJoins.delete(JoinId);
            this.showJoinNotification('Join broken');
            this.addJoinIndicators(); // Refresh UI
        } catch (err) {
            console.error('[Join] Failed to break Join:', err);
            alert('Failed to break Join');
        }
    }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => PlexiJoin.init());
} else {
    PlexiJoin.init();
}

// Export for global access
window.PlexiJoin = PlexiJoin;

export { PlexiJoin, MAX_ACTIVE_JOINS, MAX_REMOTE_USERS, setBounded };

