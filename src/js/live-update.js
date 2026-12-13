/**
 * Plexichat Live Update Hub
 *
 * Centralizes handling of gateway (WebSocket) live-update events so that
 * src/js/websocket.js can stay thin. UI modules register listeners via
 * window.LiveUpdate.on(event, handler); the WebSocket manager calls
 * window.LiveUpdate.handleGateway(eventType, data) for each dispatch.
 *
 * Design notes:
 *  - Plain pub/sub on `window.LiveUpdate`.
 *  - `handleGateway` maps gateway event names to LiveUpdate events and emits.
 *  - All side effects are guarded so missing UI surfaces / functions don't throw.
 */

var LiveUpdate = window.LiveUpdate || (function () {
    // Event names come from gateway DISPATCH frames, i.e. they are
    // attacker-influenced. A plain `{}` resolves inherited Object.prototype
    // keys: `on('__proto__', handler)` reads the prototype as a truthy bucket
    // and then throws on `.push`, and an event named `hasOwnProperty` /
    // `valueOf` makes `emit` treat an inherited method as a handler list. A
    // null-prototype map has no inherited keys, so only names explicitly
    // registered through `on()` can ever be emitted to.
    var listeners = Object.create(null);

    // Listener lists are copy-on-write: on()/off() install a NEW array and
    // never mutate the one an in-progress emit may be iterating. emit() can
    // therefore walk the current array directly instead of cloning it on
    // every dispatch (one array allocation + copy per gateway event that has
    // listeners), while keeping exactly the snapshot semantics the clone
    // provided: a handler added or removed mid-emit only affects the next
    // emit, never the one already running. Registration is not a hot path
    // (two call sites), dispatch is.
    function on(event, handler) {
        if (typeof handler !== 'function') return;
        var hs = listeners[event];
        listeners[event] = hs ? hs.concat(handler) : [handler];
    }

    function off(event, handler) {
        var hs = listeners[event];
        if (!hs || typeof handler !== 'function') return;
        var kept = [];
        for (var i = 0; i < hs.length; i++) {
            if (hs[i] !== handler) kept.push(hs[i]);
        }
        if (kept.length) listeners[event] = kept;
        else delete listeners[event];
    }

    function emit(event, data) {
        var hs = listeners[event];
        if (!hs || !hs.length) return;
        // hs is a stable snapshot: on()/off() replace the bucket instead of
        // mutating it, so iteration can neither skip neighbours nor drag in
        // handlers registered during this emit.
        for (var i = 0; i < hs.length; i++) {
            try {
                hs[i](data);
            } catch (err) {
                console.error('[LiveUpdate] handler for "' + event + '" threw:', err);
            }
        }
    }

    // Gateway frames are stripped of dangerous *keys* at the receive boundary,
    // but the *values* they carry are opaque strings. Those values are used
    // below as plain-object keys (AppState.roles[guild_id], ...). A value of
    // "__proto__", "constructor" or "prototype" resolves to an inherited
    // Object.prototype member instead of a fresh bucket: `.findIndex`/`.push`
    // then throw and abort the dispatch, and an assignment such as
    // `AppState.bans[id] = list` rewrites the shared map's prototype. Only
    // accept primitive, non-dangerous keys.
    function safeStateKey(value) {
        if (typeof value !== 'string' && typeof value !== 'number') return null;
        var key = String(value);
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') return null;
        // AppState buckets are plain objects with Object.prototype. A gateway
        // id of "toString" / "valueOf" / "hasOwnProperty" resolves to an
        // inherited method instead of a fresh array bucket: the subsequent
        // .findIndex/.some/.filter call then throws and aborts the whole
        // dispatch, so subscribers never receive the event. Snowflake ids are
        // numeric strings and can never collide with these names.
        if (key in Object.prototype) return null;
        return key;
    }

    // Object.assign() copies with [[Set]], so an own "__proto__" key on a
    // JSON-parsed gateway payload sets the *merged object's* prototype; a
    // later `merged.isAdmin` read then resolves to an attacker-chosen value.
    // Define each own key explicitly so dangerous names stay inert own
    // properties and cannot reach a setter.
    function safeMerge() {
        var out = {};
        for (var i = 0; i < arguments.length; i++) {
            var src = arguments[i];
            if (!src || typeof src !== 'object') continue;
            Object.keys(src).forEach(function (key) {
                Object.defineProperty(out, key, {
                    value: src[key], enumerable: true, configurable: true, writable: true,
                });
            });
        }
        return out;
    }

    // ---- bounded gateway caches ----
    // Gateway CREATE/ADD events are attacker-influenced in *count*: a malicious
    // or compromised gateway (or a replayed / buggy event stream) can emit an
    // unlimited number of dispatches. Each handler below caches the payload in
    // a long-lived AppState bucket keyed by a server/parent id. Without bounds
    // those arrays grow forever (memory exhaustion) and every later
    // findIndex()/some() scan is O(n) — quadratic total work over a flood. Cap
    // both the entries in each bucket and the number of buckets per map,
    // evicting oldest first. A CREATE for an existing id replaces it rather
    // than appending a duplicate (THREAD_CREATE previously had no dedup at all).
    var MAX_GATEWAY_CACHE_ENTRIES = 200;
    var MAX_GATEWAY_CACHE_BUCKETS = 256;

    function boundCacheList(list) {
        if (list.length > MAX_GATEWAY_CACHE_ENTRIES) {
            list.splice(0, list.length - MAX_GATEWAY_CACHE_ENTRIES);
        }
        return list;
    }

    function boundCacheMap(map) {
        var keys = Object.keys(map);
        for (var i = 0; i < keys.length - MAX_GATEWAY_CACHE_BUCKETS; i++) {
            delete map[keys[i]];
        }
    }

    function commitCacheList(map, key, list) {
        map[key] = boundCacheList(list);
        boundCacheMap(map);
    }

    // ---- helper: re-render a server-settings tab only if it's currently open ----

    function serverSettingsTabOpen(tabId) {
        var el = document.getElementById(tabId);
        if (!el) return false;
        // Visible if not hidden and not inside a hidden modal/section.
        if (el.classList.contains('hidden')) return false;
        var modal = el.closest('.modal');
        if (modal && modal.classList.contains('hidden')) return false;
        return true;
    }

    // An admin editing 20 roles (or banning 20 users) emits 20 gateway frames
    // in one burst. Each handler used to fire a full REST refetch of the list
    // while its settings tab was open, so every refetch after the first in the
    // burst was redundant work. Coalesce to one load per (tab, server) per
    // microtask. The visibility guard is still evaluated at dispatch time and
    // the loader reference is captured then, so a closed tab or a different
    // server behaves exactly as before — only duplicate refetches collapse.
    var pendingSettingsRefreshes = Object.create(null);
    var settingsRefreshScheduled = false;

    function enqueueSettingsRefresh(key, serverId, loader) {
        if (typeof loader !== 'function') return;
        // Key by both kind and server: two servers' tabs cannot be open at
        // once, but preserving each distinct server keeps the old behaviour
        // for mixed-server bursts instead of silently dropping one refetch.
        pendingSettingsRefreshes[key + ':' + serverId] = { serverId: serverId, loader: loader };
        if (settingsRefreshScheduled) return;
        settingsRefreshScheduled = true;
        // Resolved-promise continuation is a microtask; used instead of the
        // queueMicrotask global for the same lint reason as websocket.js.
        Promise.resolve().then(function () {
            settingsRefreshScheduled = false;
            var pending = pendingSettingsRefreshes;
            pendingSettingsRefreshes = Object.create(null);
            var keys = Object.keys(pending);
            for (var i = 0; i < keys.length; i++) {
                var job = pending[keys[i]];
                try {
                    job.loader(job.serverId);
                } catch (err) {
                    console.warn('[LiveUpdate] settings refresh failed:', err);
                }
            }
        });
    }

    function refreshRolesIfOpen(serverId) {
        var list = document.getElementById('roles-list');
        if (serverId && list && serverSettingsTabOpen('roles-list') &&
            typeof loadServerRoles === 'function') {
            enqueueSettingsRefresh('roles', serverId, loadServerRoles);
        }
    }

    function refreshBansIfOpen(serverId) {
        var list = document.getElementById('bans-list');
        if (serverId && list && serverSettingsTabOpen('bans-list') &&
            typeof loadServerBans === 'function') {
            enqueueSettingsRefresh('bans', serverId, loadServerBans);
        }
    }

    function refreshInvitesIfOpen(serverId) {
        var list = document.getElementById('server-invites-list');
        if (serverId && list && serverSettingsTabOpen('server-invites-list') &&
            typeof loadServerInvites === 'function') {
            enqueueSettingsRefresh('invites', serverId, loadServerInvites);
        }
    }

    function refreshWebhooksIfOpen(serverId) {
        var list = document.getElementById('server-webhooks-list');
        if (serverId && list && serverSettingsTabOpen('server-webhooks-list') &&
            typeof loadServerWebhooks === 'function') {
            enqueueSettingsRefresh('webhooks', serverId, loadServerWebhooks);
        }
    }

    // ---- named gateway handlers ----

    function handleUserUpdate(d) {
        var user = d && d.user;
        if (!user || !user.id) return;

        var current = AppState.currentUser;
        var isCurrent = current && String(current.id) === String(user.id);

        // F6: the server USER_UPDATE payload carries the avatar under
        // ``avatar_url`` (the vocabulary used by every REST schema and the
        // relationships listing). The old code read ``user.avatar``, so an
        // avatar change never reached cached relationship entries until a
        // full refetch. Normalize with a legacy fallback.
        var avatarUrl = user.avatar_url !== undefined ? user.avatar_url : user.avatar;

        if (isCurrent) {
            // Merge fields into current user cache. A gateway payload can carry
            // an own "__proto__" key, so merge without invoking setters.
            AppState.currentUser = safeMerge(current, user);
            if (typeof updateUserPanel === 'function') updateUserPanel();
            var avatarEl = document.getElementById('user-avatar');
            if (avatarEl && typeof renderAvatar === 'function') window.renderAvatar(avatarEl, AppState.currentUser);
        } else {
            // Update any on-screen avatar for this user (members list, profile, etc.).
            if (typeof renderAvatar === 'function') {
                var av = document.querySelector('.avatar[data-user-id="' + (typeof escapeCssSelector === 'function' ? escapeCssSelector(user.id) : user.id) + '"]');
                if (av) window.renderAvatar(av, user);
            }
        }

        // Update cached relationship entries for this user (avatar/username refresh).
        if (AppState.relationships && AppState.relationships.length) {
            var updated = false;
            for (var i = 0; i < AppState.relationships.length; i++) {
                var rel = AppState.relationships[i];
                if (String(rel.user_id) === String(user.id)) {
                    if (user.username) rel.username = user.username;
                    if (user.display_name) rel.display_name = user.display_name;
                    if (avatarUrl !== undefined) rel.avatar_url = avatarUrl;
                    if (user.global_name) rel.global_name = user.global_name;
                    updated = true;
                }
            }
            if (updated && typeof renderFriendsList === 'function' && !AppState.currentServer) {
                window.renderFriendsList();
            }
        }

        emit('USER_UPDATE', d);
    }

    function handleMessageDeleteBulk(d) {
        if (!d) return;
        var channelId = d.channel_id;
        var ids = Array.isArray(d.message_ids) ? d.message_ids : [];

        // Remove DOM nodes for the affected messages if we're viewing that channel.
        var activeChannelId = AppState.currentChannel && AppState.currentChannel.id;
        if (channelId && String(activeChannelId) === String(channelId) && typeof escapeCssSelector === 'function') {
            // A bulk delete can carry an arbitrary number of ids. Running one
            // full-document CSS-selector query per id made the DOM pass O(n)
            // scans for a single event. Index the rendered rows with one query
            // and resolve each id with an O(1) Map lookup instead. The index is
            // built fresh from the CURRENT DOM on every event and never retained
            // at module scope, so a channel/account switch can never leave a
            // stale element from the previous view in the lookup. Keying on the
            // raw attribute value preserves first-match semantics without
            // interpolating untrusted ids into a selector at all.
            var rowsById = new Map();
            var rows = document.querySelectorAll('[data-message-id]');
            for (var r = 0; r < rows.length; r++) {
                var rowId = rows[r].getAttribute('data-message-id');
                if (rowId !== null && !rowsById.has(rowId)) rowsById.set(rowId, rows[r]);
            }
            for (var i = 0; i < ids.length; i++) {
                var el = rowsById.get(String(ids[i]));
                if (el) el.remove();
            }
        }

        // Invalidate message cache if present.
        if (window.MessageState && typeof window.MessageState.invalidateMessages === 'function') {
            window.MessageState.invalidateMessages(channelId, ids);
        }

        emit('MESSAGE_DELETE_BULK', d);
    }

    function handleReactionRemoveAll(d) {
        if (!d) return;
        var channelId = d.channel_id;

        if (window.MessageState && typeof window.MessageState.handleReactionRemoveAll === 'function') {
            window.MessageState.handleReactionRemoveAll(d, function () {
                if (typeof window.renderMessages === 'function' && String(AppState.currentChannel && AppState.currentChannel.id) === String(channelId)) {
                    window.renderMessages(channelId);
                }
            });
        }

        emit('MESSAGE_REACTION_REMOVE_ALL', d);
    }

    function handleReactionRemoveEmoji(d) {
        if (!d || !d.emoji) return;
        var channelId = d.channel_id;

        if (window.MessageState && typeof window.MessageState.handleReactionRemoveEmoji === 'function') {
            window.MessageState.handleReactionRemoveEmoji(d, function () {
                if (typeof window.renderMessages === 'function' && String(AppState.currentChannel && AppState.currentChannel.id) === String(channelId)) {
                    window.renderMessages(channelId);
                }
            });
        }

        emit('MESSAGE_REACTION_REMOVE_EMOJI', d);
    }

    function handleChannelPinsUpdate(d) {
        if (!d) return;
        // Refresh the pinned messages modal if it's open for this channel.
        if (typeof showPinnedMessages === 'function') {
            var pinnedModal = document.getElementById('pinned-messages-modal');
            if (pinnedModal && !pinnedModal.classList.contains('hidden')) {
                window.showPinnedMessages();
            }
        }
        emit('CHANNEL_PINS_UPDATE', d);
    }

    function handleGuildRoleCreate(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.roles = AppState.roles || {};
            if (d.role) {
                var roles = AppState.roles[serverId] || [];
                var idx = roles.findIndex(function (r) { return String(r.id) === String(d.role.id); });
                if (idx >= 0) roles[idx] = d.role; else roles.push(d.role);
                commitCacheList(AppState.roles, serverId, roles);
                refreshRolesIfOpen(serverId);
            }
        }
        emit('GUILD_ROLE_CREATE', d);
    }

    function handleGuildRoleUpdate(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null && d.role) {
            AppState.roles = AppState.roles || {};
            var roles = AppState.roles[serverId] || [];
            var idx = roles.findIndex(function (r) { return String(r.id) === String(d.role.id); });
            if (idx >= 0) roles[idx] = safeMerge(roles[idx], d.role);
            else roles.push(d.role);
            commitCacheList(AppState.roles, serverId, roles);
            refreshRolesIfOpen(serverId);
            // Member list rendering depends on role hoist/colors.
            if (AppState.currentServer && String(AppState.currentServer.id) === String(serverId) && typeof renderMembersList === 'function') {
                renderMembersList(serverId);
            }
        }
        emit('GUILD_ROLE_UPDATE', d);
    }

    function handleGuildRoleDelete(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            // Losing a role we held can revoke role-derived `server.manage`,
            // which the Stash manager uses to authorize preview/download of
            // server-scoped items. Drop cached signed capability URLs only
            // when the deleted role was actually ours - role deletions for
            // other members must not bust a still-valid cache.
            var me = AppState.currentUser && AppState.currentUser.id;
            var roster = AppState.members && AppState.members[serverId];
            var mine = Array.isArray(roster) ? roster.find(function (m) {
                return m && String(m.user_id || m.id) === String(me);
            }) : null;
            if (me != null && mine && Array.isArray(mine.roles)
                && mine.roles.some(function (r) { return String(r) === String(d.role_id); })) {
                try { globalThis.window?.invalidateStashCapability?.(); } catch { /* no Stash UI */ }
            }
            AppState.roles = AppState.roles || {};
            var roles = AppState.roles[serverId] || [];
            commitCacheList(AppState.roles, serverId, roles.filter(function (r) { return String(r.id) !== String(d.role_id); }));
            refreshRolesIfOpen(serverId);
        }
        emit('GUILD_ROLE_DELETE', d);
    }

    function handleGuildBanAdd(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.bans = AppState.bans || {};
            var bans = AppState.bans[serverId] || [];
            if (d.user_id && !bans.some(function (b) { return String(b.user_id) === String(d.user_id); })) {
                bans.push({ user_id: d.user_id, reason: d.reason });
            }
            commitCacheList(AppState.bans, serverId, bans);
            refreshBansIfOpen(serverId);
        }
        emit('GUILD_BAN_ADD', d);
    }

    function handleGuildBanRemove(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.bans = AppState.bans || {};
            commitCacheList(AppState.bans, serverId, (AppState.bans[serverId] || []).filter(function (b) {
                return String(b.user_id) !== String(d.user_id);
            }));
            refreshBansIfOpen(serverId);
        }
        emit('GUILD_BAN_REMOVE', d);
    }

    function handleInviteCreate(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.invites = AppState.invites || {};
            var invites = AppState.invites[serverId] || [];
            if (d.invite) {
                var code = d.invite.code;
                var idx = invites.findIndex(function (inv) { return String(inv.code) === String(code); });
                if (idx >= 0) invites[idx] = d.invite; else invites.push(d.invite);
            }
            commitCacheList(AppState.invites, serverId, invites);
            refreshInvitesIfOpen(serverId);
        }
        emit('INVITE_CREATE', d);
    }

    function handleInviteDelete(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.invites = AppState.invites || {};
            commitCacheList(AppState.invites, serverId, (AppState.invites[serverId] || []).filter(function (inv) {
                return String(inv.code) !== String(d.code);
            }));
            refreshInvitesIfOpen(serverId);
        }
        emit('INVITE_DELETE', d);
    }

    function handleWebhooksUpdate(d) {
        if (!d) return;
        var serverId = safeStateKey(d.guild_id);
        if (serverId !== null) {
            AppState.webhooks = AppState.webhooks || {};
            AppState.webhooks[serverId] = true; // cache invalidation marker
            boundCacheMap(AppState.webhooks);
            refreshWebhooksIfOpen(serverId);
        }
        emit('WEBHOOKS_UPDATE', d);
    }

    function handleThreadCreate(d) {
        if (!d || !d.id) return;
        var parentId = safeStateKey(d.parent_id);
        if (parentId !== null) {
            AppState.threads = AppState.threads || {};
            var created = AppState.threads[parentId] || [];
            // A replayed CREATE used to append indefinitely; replace by id.
            var createIdx = created.findIndex(function (t) { return String(t.id) === String(d.id); });
            if (createIdx >= 0) created[createIdx] = d; else created.push(d);
            commitCacheList(AppState.threads, parentId, created);
            // No threads UI exists yet — cache only.
            if (typeof console !== 'undefined' && console.debug) {
                console.debug('[LiveUpdate] THREAD_CREATE cached (no UI):', d.id);
            }
        }
        emit('THREAD_CREATE', d);
    }

    function handleThreadUpdate(d) {
        if (!d || !d.id) return;
        var parentId = safeStateKey(d.parent_id);
        if (parentId !== null) {
            AppState.threads = AppState.threads || {};
            var list = AppState.threads[parentId] || [];
            var idx = list.findIndex(function (t) { return String(t.id) === String(d.id); });
            if (idx >= 0) list[idx] = safeMerge(list[idx], d); else list.push(d);
            commitCacheList(AppState.threads, parentId, list);
            if (typeof console !== 'undefined' && console.debug) {
                console.debug('[LiveUpdate] THREAD_UPDATE cached (no UI):', d.id);
            }
        }
        emit('THREAD_UPDATE', d);
    }

    function handleThreadDelete(d) {
        if (!d || !d.id) return;
        var parentId = safeStateKey(d.parent_id);
        if (parentId !== null) {
            AppState.threads = AppState.threads || {};
            if (AppState.threads[parentId]) {
                commitCacheList(AppState.threads, parentId, AppState.threads[parentId].filter(function (t) {
                    return String(t.id) !== String(d.id);
                }));
            }
            if (typeof console !== 'undefined' && console.debug) {
                console.debug('[LiveUpdate] THREAD_DELETE cached (no UI):', d.id);
            }
        }
        emit('THREAD_DELETE', d);
    }

    function handleSecurityAlert(d) {
        if (!d) return;
        var action = d.action;
        var detail = d.detail || '';
        var userId = d.user_id;

        if (typeof showToast === 'function') {
            var msg = 'Security alert';
            if (action) msg += ': ' + action;
            if (detail) msg += ' — ' + detail;
            window.showToast(msg, 'warning');
        }

        var isCurrent = AppState.currentUser && String(AppState.currentUser.id) === String(userId);
        if (isCurrent && (action === 'session_revoked' || action === 'account_locked' || action === 'two_factor_disabled')) {
            // Soft re-auth prompt: warn and redirect for session revocation.
            if (action === 'session_revoked') {
                if (typeof showToast === 'function') {
                    window.showToast('Your session was revoked. Redirecting to login…', 'error');
                }
                setTimeout(function () {
                    window.location.href = '/login?force_logout=1';
                }, 1500);
            }
        }

        emit('SECURITY_ALERT', d);
    }

    // ---- gateway -> LiveUpdate event mapping ----

    // Null-prototype for the same reason as `listeners` above: `handleGateway`
    // indexes this map with the gateway-supplied event name. With a plain `{}`
    // a frame named `hasOwnProperty` / `valueOf` resolved to an inherited
    // Object.prototype method and `fn(data)` invoked it with `this` undefined,
    // throwing a TypeError that aborted dispatch. `constructor` silently
    // called `Object(data)`. No inherited key can be mistaken for a handler
    // now; unknown names simply fall through to `emit` as before.
    var GATEWAY_HANDLERS = Object.assign(Object.create(null), {
        USER_UPDATE: handleUserUpdate,
        MESSAGE_DELETE_BULK: handleMessageDeleteBulk,
        MESSAGE_REACTION_REMOVE_ALL: handleReactionRemoveAll,
        MESSAGE_REACTION_REMOVE_EMOJI: handleReactionRemoveEmoji,
        CHANNEL_PINS_UPDATE: handleChannelPinsUpdate,
        GUILD_ROLE_CREATE: handleGuildRoleCreate,
        GUILD_ROLE_UPDATE: handleGuildRoleUpdate,
        GUILD_ROLE_DELETE: handleGuildRoleDelete,
        GUILD_BAN_ADD: handleGuildBanAdd,
        GUILD_BAN_REMOVE: handleGuildBanRemove,
        INVITE_CREATE: handleInviteCreate,
        INVITE_DELETE: handleInviteDelete,
        WEBHOOKS_UPDATE: handleWebhooksUpdate,
        THREAD_CREATE: handleThreadCreate,
        THREAD_UPDATE: handleThreadUpdate,
        THREAD_DELETE: handleThreadDelete,
        SECURITY_ALERT: handleSecurityAlert
    });

    /**
     * Single entry point called by the WebSocket manager for every dispatch.
     * Maps known gateway events to handlers; unrecognized events are still
     * emitted (so listeners can opt in) but produce no side effects here.
     */
    function handleGateway(eventType, data) {
        var fn = GATEWAY_HANDLERS[eventType];
        if (typeof fn === 'function') {
            fn(data);
        } else {
            // Forward unknown events for any interested listeners.
            emit(eventType, data);
        }
    }

    return {
        on: on,
        off: off,
        emit: emit,
        handleGateway: handleGateway,
        _handlers: GATEWAY_HANDLERS
    };
})();

window.LiveUpdate = LiveUpdate;
