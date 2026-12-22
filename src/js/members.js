/**
 * Plexichat Server Member Management
 */

// Windowed rendering for large rosters. Exposes window.BoundedList; the member
// list uses it to cap mounted rows instead of building a node per member.
import './ui/bounded-list.js';
// UX-145: the roster is a re-rendered (windowed) list. BoundedList only
// re-derives tab stops for role="option" rows, so member rows kept the
// tabIndex 0 assigned in createMemberItem and produced N Tab stops. The
// active flag now drives the attribute on both render and selection.
import {
    memberItemTabIndex,
    setMemberListTabStops,
} from './ui/member-list-tabindex.js';
// The members sidebar header is retained from app.html; its painted count
// and accessible name/live semantics are rewritten together on every render.
import { syncMembersHeaderCount } from './members-header-count-aria.js';
// Pronouns next to the display name in the profile modal. The value comes
// from the visibility-projected profile GET (see profile-pronouns.js), never
// from the member payload, so a private/limited profile shows nothing.
import { syncProfilePronouns } from './profile-pronouns.js';
// Per-user accent ring on the profile-modal avatar. Same visibility-projected
// profile GET as pronouns; only a validated #RRGGBB ever reaches inline CSS.
import { syncProfileAccent } from './profile-accent.js';
// The profiled user's local time, from the same visibility-projected profile
// GET. Refreshes while the modal stays open and stops itself once it closes.
import { startProfileLocalTimeRefresh } from './profile-local-time.js';
// Private per-viewer note about the profiled user, shown only for other
// users in the shared profile modal (never for self, never to the target).
import { initProfilePrivateNote } from './friends/profile/private-note.js';
// Relationship actions shared with the friends surface. Imported directly
// (not through the window bridges) so the profile sheet can offer the same
// allowed actions for a blocked or pending relationship as the friends list.
import { unblockUser } from './friends/actions/blocking.js';
import {
    acceptFriendRequest,
    declineFriendRequest,
    cancelFriendRequest,
} from './friends/actions/requests.js';
// Bounded LRU memoization of the pure per-row render derivations (presence
// token, escaped initials/name, sanitized avatar colour). The guards still run
// on every miss; see ui/member-render-safety.js for the full rationale.
import {
    normalizePresenceStatus,
    presenceDotLabel,
    safeMemberRow,
} from './ui/member-render-safety.js';
// Statically imported escapers: `window.escapeHtml`, `window.escapeAttribute`
// and the bare global `sanitizeCssColor` are writable bridges installed by
// ui/index.js. Another page script, a DOM-clobbering gadget or a load-order
// race can replace them with identity functions, which turns every
// server-controlled value in the role / badge / tier templates below into a
// stored-XSS sink. The static imports cannot be clobbered from outside the
// module; the guards still run in full on every render.
import { escapeHtml, escapeAttribute, sanitizeCssColor } from './ui/sanitize.js';
// The Manage Roles dialog joins the shared modal stack: openModal moves
// focus into it, adds dialog semantics and traps Tab; closeModal restores
// focus to the member control that opened it instead of dropping it on <body>.
import { openModal, closeModal } from './ui/modal.js';
// The tier-limits bubble is a separately rendered (structured HTML) tooltip,
// but its placement clamp and its Escape / viewport-scroll dismissal are the
// same behaviour as the shared tooltip in ui/tooltip.js. Reuse those helpers
// instead of maintaining a second copy here.
import { createTooltipDismissal, resolveTooltipPosition } from './ui/tooltip.js';

function getSafeRoleColor(color) {
    return typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '';
}

// Per-render index of the CURRENT server's usable (coloured, non-default)
// roles. Finding a member's highest-positioned coloured role used to scan every
// server role for every member with two .includes() calls and then sort the
// matches — O(serverRoles x rolesPerMember) plus a per-member hierarchy sort on
// every mounted row. Indexing once per renderMembersList() call reduces that to
// O(rolesPerMember) Map lookups per member.
//
// The index is rebuilt from AppState on every render (BoundedList keeps only
// this render's createItem closure on scroll), so it can never serve stale or
// cross-user role data. getSafeRoleColor remains the sole colour gate; id
// coercion matches the old `member.roles.includes(r.id) ||
// member.roles.includes(String(r.id))` predicate exactly.
function buildRoleColorIndex(serverRoles) {
    const byId = new Map();
    for (let i = 0; i < serverRoles.length; i += 1) {
        const role = serverRoles[i];
        const color = getSafeRoleColor(role.color);
        if (!color || color === '#000000' || color === '#99aab5') continue;
        const entry = { color, position: role.position || 0, order: i };
        // Value-keyed Map (no prototype chain). Index under both the raw id and
        // its string form; a per-key list keeps cross-type id collisions safe.
        // Stable tie-break on equal positions uses the original role order.
        const keys = [role.id];
        const asString = String(role.id);
        if (asString !== role.id) keys.push(asString);
        for (const key of keys) {
            let list = byId.get(key);
            if (!list) {
                list = [];
                byId.set(key, list);
            }
            list.push(entry);
        }
    }
    return byId;
}

// Gateway member chunks are untrusted. Bound both the number of entries one
// chunk may contribute and the size of the accumulated roster so a hostile or
// malformed payload cannot grow memory without limit (or blank the sidebar by
// poisoning the cached array with a non-array/non-object value).
const MAX_MEMBERS_PER_CHUNK = 5000;
const MAX_MEMBERS_PER_SERVER = 50000;

// Web storage can be refused (private mode, policy). Reading the last chosen
// status must not abort the member list that is being enriched.
function readStoredStatus() {
    try {
        return localStorage.getItem('plexichat-connected-status');
    } catch {
        return null;
    }
}

// Monotonic token for the newest member load. A server switch (or an account
// switch that clears the sidebar) can leave several getServerMembers requests
// in flight; only the newest may paint into the shared #members-list. This is
// a local request number, not cached user data, so it stays clean across
// accounts.
let membersLoadGeneration = 0;

// A failed REST load is not an empty roster. Failures are kept per server id so
// a switch cannot show another server's error panel or reuse its Retry.
const memberLoadFailed = new Set();

// Roster loads currently in flight, per server id, holding the newest
// generation for that server. #members-list is one shared element and a server
// switch never cleared it, so while the new server's roster was loading the
// sidebar kept showing the previous server's members under the new server's
// header. renderMembersList() reads this map to paint an explicit loading state
// (or the cached roster, when there is one) instead of stale rows.
const memberLoadsInFlight = new Map();

async function loadMembers(serverId) {
    const generation = ++membersLoadGeneration;
    const key = String(serverId);
    const isCurrent = () =>
        generation === membersLoadGeneration &&
        key === String(AppState.currentServer?.id);
    // Only the newest load for this server owns the loading entry; a
    // superseded one must not clear it out from under its successor.
    const settle = () => {
        if (memberLoadsInFlight.get(key) === generation) memberLoadsInFlight.delete(key);
    };
    const list = document.getElementById('members-list');
    memberLoadFailed.delete(key);
    memberLoadsInFlight.set(key, generation);
    list?.setAttribute?.('aria-busy', 'true');
    // Paint this server's state immediately: its cached roster when there is
    // one, otherwise a loading message. Without this the shared sidebar kept
    // the previous server's rows until the request resolved.
    if (isCurrent()) renderMembersList(serverId);

    // Load roles first for proper member display. A failed role load only
    // costs role colours/grouping; it must not abort the roster load (and
    // leave the in-flight entry behind).
    try {
        await loadRolesForMembers(serverId);
    } catch {
        // Continue with whatever roles are already cached.
    }
    
    // Try to load via WebSocket if connected (faster, handles presence better)
    if (WebSocketManager.isConnected()) {
        WebSocketManager.send({
            op: WS_OPCODES.REQUEST_GUILD_MEMBERS,
            d: { guild_id: String(serverId) }
        });
        // We don't return here - we'll still trigger REST fallback if WS fails or is slow
    }
    
    // A network failure rejects instead of resolving with {error}. Treat it as
    // a failed load so the loading state settles into the retry panel instead
    // of staying on screen forever.
    let result;
    try {
        result = await PlexiAPI.getServerMembers(serverId);
    } catch (error) {
        result = { error: { message: error?.message || 'Network error' } };
    }
    if (!isCurrent()) {
        settle();
        return;
    }
    if (list) list.removeAttribute('aria-busy');
    if (result.error) {
        settle();
        // If we already have members from WS, don't show an error: that roster
        // is real data. Otherwise flag the failure so renderMembersList offers
        // a retry instead of the misleading "no members in this server" state.
        const hasMembers = Array.isArray(AppState.members[serverId]) && AppState.members[serverId].length > 0;
        if (!hasMembers) {
            memberLoadFailed.add(key);
            renderMembersList(serverId);
            window.showToast('Failed to load members', 'error');
        }
        return;
    }
    
    // API returns {items, has_more}; tolerate a bare array for legacy responses
    const members = Array.isArray(result) ? result : (result?.items || []);
    
    // Enrich presence data from relationships (which are kept up-to-date by
    // WebSocket). The API may return stale presence, but relationships have
    // real-time updates.
    //
    // This used to run a linear `.find()` over the whole relationship list for
    // every member, making a roster load O(members × relationships) — e.g.
    // 50k members against 10k relationships is 500M comparisons on a server
    // switch. Index relationships once per load instead: O(members +
    // relationships). The Map is local to this call and rebuilt from the
    // current AppState.relationships every time, so a later relationship change
    // or account switch can never serve a stale/cross-user presence. Map keys
    // are compared by value, so a hostile id such as "__proto__" cannot resolve
    // to an inherited entry. First-match-wins semantics are preserved.
    const relationships = Array.isArray(AppState.relationships)
        ? AppState.relationships
        : [];
    const presenceById = new Map();
    for (const rel of relationships) {
        if (rel == null) continue;
        const key = String(rel.user_id);
        if (!presenceById.has(key)) presenceById.set(key, rel);
    }
    const selfId = String(AppState.currentUser?.id);

    members.forEach(member => {
        const memberId = String(member.user_id || member.id);
        
        // Check if this is the current user - use their known status
        if (memberId === selfId) {
            const currentStatus = AppState.currentUserStatus || 
                                  readStoredStatus() || 
                                  'online';
            member.presence = { status: currentStatus };
            return;
        }
        
        // Check relationships for up-to-date presence
        const rel = presenceById.get(memberId);
        if (rel?.presence?.status) {
            member.presence = rel.presence;
        }
    });
    
    // A late response for a server the user already left must neither cache
    // stale roster data nor paint it into the shared member sidebar. Require
    // both the still-active server and the newest request: a plain server-id
    // check alone would still render the oldest response in an A -> B -> A
    // switch, and writing after an account switch would leak the old account's
    // data back into a freshly cleared AppState.
    if (generation !== membersLoadGeneration ||
        String(serverId) !== String(AppState.currentServer?.id)) {
        settle();
        return;
    }

    AppState.members[serverId] = members;
    memberLoadFailed.delete(key);
    settle();
    list?.removeAttribute?.('aria-busy');
    renderMembersList(serverId);

    // If this is the current server, update input status (for timeouts)
    if (String(AppState.currentServer?.id) === String(serverId)) {
        if (typeof updateMessageInputStatus === 'function') {
            updateMessageInputStatus();
        }
    }
}

/**
 * Handle batch of members received via WebSocket
 */
function handleMembersChunk(data) {
    const serverId = data?.guild_id;
    if (!serverId) return;
    // Real roster data arrived; the earlier REST failure is no longer the
    // state to present, so drop the flag before the render below.
    memberLoadFailed.delete(String(serverId));

    // A non-array `members` value used to be stored wholesale on chunk 0;
    // renderMembersList then called .filter() on it and threw, blanking the
    // entire member sidebar. Keep only real member objects with a usable id
    // and cap the per-chunk input before anything reaches the cache/DOM.
    const members = Array.isArray(data?.members)
        ? data.members
            .filter(m => m && typeof m === 'object' && (m.user_id != null || m.id != null))
            .slice(0, MAX_MEMBERS_PER_CHUNK)
        : [];

    // Reset on the first chunk, or when the cached value is not an array
    // (e.g. poisoned by an earlier malformed payload or another caller).
    if (data.chunk_index === 0 || !Array.isArray(AppState.members[serverId])) {
        AppState.members[serverId] = [];
    }

    const existing = AppState.members[serverId];
    // Use a Set keyed by value: an object keyed by the server-supplied id
    // would inherit Object.prototype entries ("__proto__", "constructor", ...).
    const seen = new Set(existing.map(m => String(m?.user_id || m?.id)));
    for (const m of members) {
        if (existing.length >= MAX_MEMBERS_PER_SERVER) break;
        const mId = String(m.user_id || m.id);
        if (seen.has(mId)) continue;
        seen.add(mId);
        existing.push(m);
    }

    // Render if we're looking at this server
    if (String(AppState.currentServer?.id) === String(serverId)) {
        renderMembersList(serverId);
    }
}

async function loadRolesForMembers(serverId) {
    // Only load if not already cached
    if (AppState.roles?.[serverId]) return;
    
    const result = await PlexiAPI.getRoles(serverId);
    if (result.error) return;
    
    AppState.roles = AppState.roles || {};
    AppState.roles[serverId] = Array.isArray(result) ? result : [];
}

// UX-145: the row holding the sole Tab stop, keyed by user id so it
// survives roster re-renders, window swaps and presence updates.
let activeMemberId = null;

function memberRowId(member) {
    return String(member?.user_id ?? member?.id ?? '');
}

// Marks the small header entries in the flat member row model. Member rows are
// the member objects themselves, so a server-supplied `type`/`label`/`color`
// field on a member can never be mistaken for a header.
const MEMBER_LIST_HEADER = Symbol('memberListHeader');

// UX-145: selection path. Re-derive the single stop across the mounted
// rows from the newly active member instead of leaving every row at 0.
function selectMemberItem(member) {
    activeMemberId = memberRowId(member);
    const rows = Array.from(document.querySelectorAll(
        '#members-list .member-item:not(.remote-member)',
    ));
    const activeIndex = rows.findIndex(
        (row) => String(row.dataset?.userId) === activeMemberId,
    );
    setMemberListTabStops(rows, activeIndex < 0 ? 0 : activeIndex);
}

// The roster is fully re-rendered on every roster/presence/role update:
// BoundedList replaces all mounted nodes, so a member row that held DOM focus
// was discarded with them and a keyboard user's focus fell back to <body> on
// every update. Capture the focused row's stable key before the rebuild and
// restore focus to the same member afterwards. Matching is done over the
// mounted rows by dataset key (never by building a CSS selector out of the
// server-supplied id), so an untrusted member id cannot inject selector syntax.
function focusedMemberRowKey(list) {
    const active = document.activeElement;
    const row = active && typeof active.closest === 'function'
        ? active.closest('.member-item')
        : null;
    if (!row || !list.contains(row)) return null;
    return row.dataset.boundedKey || null;
}

function restoreMemberRowFocus(list, key) {
    if (!key) return;
    const rows = list.querySelectorAll('.member-item');
    for (let i = 0; i < rows.length; i += 1) {
        if (rows[i].dataset.boundedKey === key) {
            // preventScroll: the row was on screen when it was focused.
            rows[i].focus({ preventScroll: true });
            return;
        }
    }
}

function renderMembersList(serverId) {
    const list = document.getElementById('members-list');
    if (!list) return;

    const key = String(serverId);
    const failed = memberLoadFailed.has(key);
    const hasMembers = Array.isArray(AppState.members[serverId]) && AppState.members[serverId].length > 0;
    // While the newest load for this server is in flight, an empty cached
    // roster means "loading", not "no members": the shared sidebar must not
    // keep the previous server's rows or claim this server is empty.
    const loading = !hasMembers && memberLoadsInFlight.has(key);
    // Include the failure flag in the render key: an error -> roster/retry
    // transition cannot be mistaken for an unchanged empty roster.
    const renderKey = JSON.stringify([failed, key]);
    if (failed && !hasMembers) {
        if (list._memberErrorRenderKey !== renderKey) {
            window.BoundedList.dispose(list);
            list.innerHTML = '<div class="empty-state member-list-error" role="alert"><p>Could not load members.</p><button type="button" class="btn btn-secondary member-list-retry" aria-label="Retry loading members">Retry</button></div>';
            list.querySelector('.member-list-retry')?.addEventListener('click', () => { void loadMembers(key); });
            list._memberErrorRenderKey = renderKey;
        }
        return;
    }
    list._memberErrorRenderKey = null;

    const members = AppState.members[serverId] || [];
    const serverRoles = AppState.roles?.[serverId] || [];

    // Index the current server's coloured roles ONCE per render. Every member
    // row in this pass reuses it instead of re-scanning/re-sorting all roles.
    // Built from current AppState (never cached across renders), so an account
    // or server switch always gets fresh role data.
    const roleColorIndex = AppState.currentServer
        ? buildRoleColorIndex(AppState.roles?.[AppState.currentServer.id] || [])
        : null;

    // Get hoisted roles sorted by position
    const hoistedRoles = serverRoles
        .filter(r => r.hoist && !r.is_default)
        .sort((a, b) => (b.position || 0) - (a.position || 0));

    // One pass instead of two filter() passes over the whole roster. Index
    // access with an `in` check keeps filter()'s hole semantics, so a sparse
    // cached array cannot turn a hole into an undefined member row.
    //
    // The bucket decision must agree with the dot/label whitelist in
    // safeMemberRow(): online/idle/dnd are Online, EVERYTHING else --
    // offline, invisible, an unknown token, or a presence object with no
    // status -- renders as Offline. Enumerating only the known offline tokens
    // dropped any other value from both buckets, so the member silently
    // vanished from the roster (while still counting toward "Members - N")
    // even though their row would have shown an Offline dot.
    const online = [];
    const offline = [];
    for (let i = 0; i < members.length; i += 1) {
        if (!(i in members)) continue;
        const m = members[i];
        const status = m.presence?.status;
        if (status === 'online' || status === 'idle' || status === 'dnd') online.push(m);
        else offline.push(m);
    }

    // Build a flat, keyed row model in exactly the old visual order (role
    // groups, ungrouped online, offline) and let BoundedList mount only a
    // window of it. Headers are rows too, so the mounted-node cap covers
    // everything, not just the member items.
    const rows = [];
    // Member rows are the member objects themselves; only headers get a
    // wrapper. The per-row key string and the active-row flag are derived for
    // the mounted window only: BoundedList mounts at most MAX_MOUNTED_ROWS
    // (120) rows, so formatting a key and allocating a wrapper for every one of
    // a 50k roster was pure waste on every roster/presence/role repaint.
    const isHeaderRow = (row) => row != null && row[MEMBER_LIST_HEADER] === true;
    const pushHeader = (label, color, key) => rows.push({ [MEMBER_LIST_HEADER]: true, label, color, key });
    // Resolve the active row while the rows are pushed instead of scanning the
    // finished model: same first-member fallback as resolveMemberActiveRowIndex.
    const wantedActiveId = activeMemberId == null ? null : String(activeMemberId);
    let firstMemberRow = -1;
    let activeMemberRow = -1;
    const pushMembers = (bucket) => {
        for (let i = 0; i < bucket.length; i += 1) {
            const member = bucket[i];
            const index = rows.length;
            if (firstMemberRow < 0) firstMemberRow = index;
            if (wantedActiveId !== null && activeMemberRow < 0
                && memberRowId(member) === wantedActiveId) {
                activeMemberRow = index;
            }
            rows.push(member);
        }
    };

    // Group online members by hoisted role
    if (hoistedRoles.length > 0 && online.length > 0) {
        // Role ids arrive from the server and are untrusted. Keying a plain
        // object with one let an id such as "__proto__" / "constructor" resolve
        // to an inherited property, so `.push()` threw and blanked the whole
        // member list — a remotely triggerable DoS. A Map keys by value with
        // no prototype chain, so every id is safe.
        const grouped = new Map();
        const ungrouped = [];

        // One shared lookup from a member-held role id (raw or string form) to
        // its index in hoistedRoles. The old per-member Set + hoisted scan was
        // O(hoistedRoles + rolesPerMember) per online member and allocated a
        // Set for every one of them; this is O(rolesPerMember) per member with
        // no allocation, and the index is built once per render. Iterating in
        // reverse keeps the earliest hoisted role for a duplicated key, so the
        // first matching hoisted role still wins exactly as before.
        const hoistedIndexByKey = new Map();
        for (let i = hoistedRoles.length - 1; i >= 0; i -= 1) {
            const role = hoistedRoles[i];
            hoistedIndexByKey.set(role.id, i);
            const asString = String(role.id);
            if (asString !== role.id) hoistedIndexByKey.set(asString, i);
        }

        online.forEach(member => {
            const rawRoles = member.roles || [];
            let matchedIndex = -1;
            if (Array.isArray(rawRoles)) {
                for (let i = 0; i < rawRoles.length; i += 1) {
                    const index = hoistedIndexByKey.get(rawRoles[i]);
                    if (index !== undefined && (matchedIndex < 0 || index < matchedIndex)) {
                        matchedIndex = index;
                    }
                }
                // Non-array legacy values keep the old includes() path.
            } else {
                for (let i = 0; i < hoistedRoles.length; i += 1) {
                    const role = hoistedRoles[i];
                    if (rawRoles.includes(role.id) || rawRoles.includes(String(role.id))) {
                        matchedIndex = i;
                        break;
                    }
                }
            }

            if (matchedIndex < 0) {
                ungrouped.push(member);
                return;
            }
            const key = String(hoistedRoles[matchedIndex].id);
            let bucket = grouped.get(key);
            if (!bucket) {
                bucket = [];
                grouped.set(key, bucket);
            }
            bucket.push(member);
        });

        hoistedRoles.forEach(role => {
            const roleMembers = grouped.get(String(role.id)) || [];
            if (roleMembers.length > 0) {
                pushHeader(`${role.name} — ${roleMembers.length}`, getSafeRoleColor(role.color), `header:role:${role.id}`);
                pushMembers(roleMembers);
            }
        });

        if (ungrouped.length > 0) {
            pushHeader(`Online — ${ungrouped.length}`, '', 'header:online');
            pushMembers(ungrouped);
        }
    } else if (online.length > 0) {
        pushHeader(`Online — ${online.length}`, '', 'header:online');
        pushMembers(online);
    }

    if (offline.length > 0) {
        pushHeader(`Offline — ${offline.length}`, '', 'header:offline');
        pushMembers(offline);
    }

    // UX-145: derive the active flag once per render from the retained
    // member id (null -> first member row) instead of tabIndex 0 on all.
    // A retained id from a previous roster (server/account switch or a member
    // who left) can be absent here; the fallback to the first member row keeps
    // one keyboard entry point. pushMembers() tracked both indexes while it
    // built the row model, so the roster is never scanned a second time.
    const activeRowIndex = activeMemberRow >= 0 ? activeMemberRow : firstMemberRow;

    // Read the focused row before the rebuild below replaces every node, then
    // put focus back on the same member after it. A no-op when focus is
    // elsewhere (composer, a dialog, another sidebar), so this never steals it.
    const focusedKey = focusedMemberRowKey(list);

    // An empty roster used to fall through to BoundedList.render([], ...),
    // which leaves a blank sidebar with no explanation. Show a localizable
    // empty-state message instead. It is built from this render's own data and
    // replaces the list contents on every call, so a server/account switch can
    // never leave another roster's message behind.
    if (rows.length === 0) {
        window.BoundedList.dispose(list);
        list.innerHTML = loading
            ? '<div class="empty-state member-list-loading" role="status" aria-live="polite" aria-atomic="true">Loading members…</div>'
            : '<div class="empty-state" role="status" aria-live="polite" aria-atomic="true">No members in this server yet.</div>';
    } else {
        const viewportContainer = list.closest('.members-sidebar') || list;
        window.BoundedList.render(list, rows, {
            viewportContainer,
            // A member row is ~44px tall; buffer/estimate only drive spacers and
            // the window slice, the hard MAX cap is what bounds mounted nodes.
            estimate: 44,
            buffer: 20,
            maxMounted: window.BoundedList.MAX_MOUNTED_ROWS,
            getKey: (row, index) => (isHeaderRow(row)
                ? row.key
                : `member:${row.user_id ?? row.id ?? index}`),
            createItem: (row, index) => {
                if (isHeaderRow(row)) {
                    const header = document.createElement('div');
                    header.className = 'members-header';
                    const title = document.createElement('h3');
                    if (row.color) {
                        title.style.color = row.color;
                    }
                    title.textContent = row.label;
                    header.replaceChildren(title);
                    return header;
                }
                // createMemberItem keeps every existing escaping/attribute guard.
                return createMemberItem(
                row,
                roleColorIndex,
                index === activeRowIndex,
            );
            },
        });
    }

    restoreMemberRowFocus(list, focusedKey);

    // Update the sidebar header to a single, informative title (e.g. "Members — N")
    const total = members.length;
    const headerEl = document.querySelector('#members-sidebar .members-header h3');
    // Keep the retained header's visible count and its accessible name in
    // sync on every roster update path (WCAG 4.1.2 / 4.1.3).
    syncMembersHeaderCount(headerEl, total);
    const subEl = document.getElementById('members-sidebar-subtitle');
    if (subEl) subEl.textContent = '';
}

function createMemberItem(member, roleColorIndex, isActive = false) {
    const item = document.createElement('div');
    item.className = 'member-item';
    item.setAttribute('role', 'listitem');
    item.dataset.userId = member.user_id || member.id;
    
    // Get member's highest role color from this render's role index
    const roleColor = getMemberRoleColor(member, roleColorIndex);
    
    // Build avatar. The per-row derivations are bounded-LRU memoized in
    // ui/member-render-safety.js: the presence whitelist, the initials filter,
    // the HTML escaper and the CSS-colour allowlist all still run on every
    // cache miss, so a memo hit can only ever return an already-validated row.
    const userId = member.user_id || member.id;
    const displayName = member.nickname || member.username || 'Unknown';
    const row = safeMemberRow(displayName, member.presence?.status, getAvatarColor(userId));

    // Offline rows recede via this row class instead of a
    // `:has(.presence-dot.offline)` rule: the token is already whitelisted
    // here, and the in-place presence path (syncMemberPresenceDot) keeps the
    // class in step when only the dot changes.
    if (row.presenceClass === 'offline') item.classList.add('is-offline');

    item.innerHTML = `
        <div class="member-avatar" style="background: ${row.avatarColor}">
            <span class="avatar-initials">${row.initials}</span>
            <span class="presence-dot ${row.presenceClass}" role="img" aria-label="${escapeAttribute(presenceDotLabel(row.presenceClass))}"></span>
        </div>
    `;

    // The server-supplied display name goes in as text, not markup: safeMemberRow
    // has already escaped it for HTML, so interpolating the escaped copy into a
    // template would show entities literally, and interpolating the raw value
    // would be the injection the SEC audit exists to catch.
    const nameEl = document.createElement('span');
    nameEl.className = 'member-name';
    nameEl.textContent = displayName;
    item.appendChild(nameEl);

    if (roleColor) {
        nameEl.style.color = roleColor;
    }
    
    // Try to load avatar by user ID
    const avatarEl = item.querySelector('.member-avatar');
    if (typeof loadAvatarByUserId === 'function') {
        loadAvatarByUserId(avatarEl, userId);
    }
    
    // The member row is the trigger for the actions menu (Manage Roles / Kick /
    // Ban / Report ...), which has no other UI path. Make the trigger a
    // keyboard target and expose the standard Shift+F10 / ContextMenu-key
    // invocation so keyboard and screen-reader users can reach those actions
    // without a right-click. Focus into/out of the menu itself is handled by
    // ContextMenu.show()/hide().
    // UX-145: render path -- exactly one row is a Tab stop, derived from
    // the active flag rather than assigned to every mounted row.
    item.tabIndex = memberItemTabIndex(isActive);
    item.setAttribute('aria-haspopup', 'menu');
    item.addEventListener('contextmenu', (e) => {
        selectMemberItem(member);
        showMemberContextMenu(e, member);
    });
    item.addEventListener('focus', () => selectMemberItem(member));
    item.addEventListener('keydown', (e) => {
        // Enter / Space activate the row's primary action (open the profile)
        // through the same item.click() -> showMemberProfile path as a pointer
        // click. A focusable div has no implicit activation, so without this a
        // keyboard or screen-reader user had to hunt through the actions menu
        // just to open the row they were already focused on.
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            item.click();
            return;
        }
        if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return;
        e.preventDefault();
        showMemberContextMenu(e, member);
    });
    item.addEventListener('click', () => {
        selectMemberItem(member);
        showMemberProfile(member);
    });
    
    return item;
}

function getMemberRoleColor(member, colorIndex) {
    if (!colorIndex || !member.roles || member.roles.length === 0) {
        return null;
    }

    // Only roles the member actually holds are visited (O(rolesPerMember));
    // the winner is the highest position, ties broken by original role order —
    // exactly the old filter + stable sort + first-coloured logic.
    let best = null;
    for (const roleId of member.roles) {
        const matches = colorIndex.get(roleId);
        if (!matches) continue;
        for (const entry of matches) {
            if (best === null
                || entry.position > best.position
                || (entry.position === best.position && entry.order < best.order)) {
                best = entry;
            }
        }
    }

    return best ? best.color : null;
}

function showMemberContextMenu(e, member) {
    e.preventDefault();

    // A keyboard invocation (Shift+F10 / Menu key) reports clientX/clientY as
    // 0,0. Anchor the menu to the focused row instead of pinning it to the
    // viewport corner, matching the message context menu's behaviour.
    let x = e.clientX;
    let y = e.clientY;
    if (!x && !y) {
        const target = e.currentTarget
            || (e.target && typeof e.target.closest === 'function' ? e.target.closest('.member-item') : null);
        const rect = target && typeof target.getBoundingClientRect === 'function'
            ? target.getBoundingClientRect()
            : null;
        if (rect) {
            x = rect.left + 16;
            y = rect.top + Math.min(rect.height, 20);
        }
    }

    const isOwner = String(AppState.currentServer?.owner_id) === String(AppState.currentUser?.id);
    const isSelf = String(member.user_id || member.id) === String(AppState.currentUser?.id);
    
    const items = [
        { label: 'View Profile', action: 'profile', handler: () => showMemberProfile(member) },
        { label: 'Message', action: 'dm', handler: () => openDM(member.user_id || member.id) }
    ];
    
    if (!isSelf) {
        const isFriend = AppState.relationships.some(r => String(r.user_id) === String(member.user_id || member.id) && r.status === 'friend');
        
        if (!isFriend) {
            items.push({ label: 'Add Friend', action: 'friend', handler: () => window.sendFriendRequest(member.user_id || member.id) });
        }
        
        items.push({ separator: true });
        items.push({ label: 'Report User', action: 'report', danger: true, handler: () => {
            if (typeof showReportUserModal === 'function') {
                showReportUserModal(member.user_id || member.id, member.username);
                return;
            }
            window.showToast('Report dialog is unavailable right now', 'error');
        }});
    }
    
    if (!isSelf) {
        const serverId = AppState.currentServer?.id;
        const canManageRoles = window.hasPermission(serverId, 'members.manage_roles');
        const canKick = window.hasPermission(serverId, 'members.kick');
        const canBan = window.hasPermission(serverId, 'members.ban');
        
        // Only show management section if user has at least one permission
        if (isOwner || canManageRoles || canKick || canBan) {
            items.push({ separator: true });
            
            if (isOwner || canManageRoles) {
                items.push({ label: 'Manage Roles', action: 'roles', handler: () => openMemberRolesModal(member) });
            }
            if (isOwner || canKick) {
                items.push({ label: 'Kick', action: 'kick', danger: true, handler: () => kickMember(member.user_id || member.id) });
            }
            if (isOwner || canBan) {
                items.push({ label: 'Ban', action: 'ban', danger: true, handler: () => banMember(member.user_id || member.id) });
            }
        }
    }
    
    ContextMenu.show(x, y, items);
}

/**
 * Open modal to manage a member's roles
 */
async function openMemberRolesModal(member) {
    const serverId = AppState.currentServer?.id;
    if (!serverId) return;

    const memberId = String(member.user_id || member.id);

    // Load latest roles for the server
    await loadRolesForMembers(serverId);
    const serverRoles = AppState.roles[serverId] || [];
    
    // Filter out default role (@everyone) as it can't be removed
    const assignableRoles = serverRoles.filter(r => !r.is_default);
    
    let modal = document.getElementById('member-roles-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'member-roles-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header modal-header-has-close">
                    <h2 id="role-modal-title">Manage Roles</h2>
                    <button class="close-btn" data-close aria-label="Close manage roles dialog" title="Close manage roles dialog">&times;</button>
                </div>
                <div class="member-info-brief">
                    <span id="role-modal-username"></span>
                </div>
                <div class="roles-selection-list" id="member-roles-list" role="group" aria-labelledby="role-modal-title">
                    ${renderMenuLoading('Loading roles...')}
                </div>
                <div class="modal-actions">
                    <button class="btn btn-primary" data-close>Done</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('member-roles-modal'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => closeModal('member-roles-modal'));
        });
    }

    document.getElementById('role-modal-username').textContent = member.nickname || member.username;
    const list = document.getElementById('member-roles-list');
    
    if (assignableRoles.length === 0) {
        list.innerHTML = '<div class="empty-state">No roles created in this server yet.</div>';
    } else {
        list.innerHTML = assignableRoles.map(role => {
            const hasRole = member.roles?.includes(role.id) || member.roles?.includes(String(role.id));
            const roleColor = getSafeRoleColor(role.color);
            const colorStyle = roleColor ? `border-left: 4px solid ${roleColor}` : '';
            return `
                <div class="role-selection-item ${hasRole ? 'active' : ''}" data-role-id="${escapeAttribute(String(role.id))}" style="${colorStyle}">
                    <span>${escapeHtml(role.name)}</span>
                    <input type="checkbox" aria-label="${escapeAttribute(role.name)}" ${hasRole ? 'checked' : ''}>
                </div>
            `;
        }).join('');

        list.querySelectorAll('.role-selection-item').forEach(item => {
            item.addEventListener('click', async (e) => {
                e.preventDefault();
                const roleId = item.dataset.roleId;
                const checkbox = item.querySelector('input');
                const isAdding = !checkbox.checked;

                // Pin the account and server that own this toggle before the
                // request: the member-roles dialog and the member sidebar are
                // shared by a same-tab account / server switch, so the
                // continuation below must not mutate the new context's roster,
                // repaint its sidebar or toast in its name.
                const ownerAccountId = String(AppState.currentUser?.id ?? '');
                const ownerServerId = String(serverId);

                // Show spinner while updating
                const origContent = item.innerHTML;
                const spinnerLabel = isAdding ? 'Adding role…' : 'Removing role…';
                item.innerHTML = '<span class="inline-loading">' + window.renderSpinner('sm') + '<span style="margin-left:6px;font-size:12px">' + spinnerLabel + '</span></span>';

                let result;
                if (isAdding) {
                    result = await PlexiAPI.assignRole(serverId, memberId, roleId);
                } else {
                    result = await PlexiAPI.removeRole(serverId, memberId, roleId);
                }

                item.innerHTML = origContent;
                // The row restore above is harmless on a detached node, but
                // the checkbox/member-state writes, the roster repaint and the
                // toasts belong to the previous account/server: drop them.
                if (ownerAccountId !== String(AppState.currentUser?.id ?? '') ||
                    ownerServerId !== String(AppState.currentServer?.id ?? '')) {
                    return;
                }

                if (!result.error) {
                    // Restoring innerHTML rebuilt the checkbox: the reference
                    // captured before the spinner is detached, so writing to it
                    // never changes what the user sees. Re-query the live input
                    // or the next click reads the stale state and repeats the
                    // same operation instead of toggling back.
                    const liveCheckbox = item.querySelector('input');
                    if (liveCheckbox) liveCheckbox.checked = isAdding;
                    item.classList.toggle('active', isAdding);
                    // Update local member state
                    if (isAdding) {
                        if (!member.roles) member.roles = [];
                        member.roles.push(roleId);
                    } else {
                        member.roles = member.roles.filter(r => String(r) !== String(roleId));
                    }
                    renderMembersList(serverId);
                    window.showToast(isAdding ? 'Role assigned' : 'Role removed', 'success');
                } else {
                    window.showToast('Failed to update role: ' + result.error.message, 'error');
                }
            });
        });
    }

    openModal('member-roles-modal');
}

async function showMemberProfile(member) {
    const userId = member.user_id || member.id;
    
    // Fetch full user data from API for accurate info
    let userData = member;
    try {
        const result = await PlexiAPI.getUser(userId);
        if (!result.error) {
            userData = { ...member, ...result };
        }
    } catch (e) {
        console.warn('Failed to fetch user data:', e);
    }
    
    // Fetch presence
    let presenceData = member.presence || {};
    try {
        const presenceResult = await PlexiAPI.getPresence(userId);
        if (!presenceResult.error) {
            presenceData = presenceResult;
        }
    } catch (e) {
        console.warn('Failed to fetch presence:', e);
    }

    // Fetch the visibility-projected profile for pronouns. getUser (the
    // public user payload) carries no pronouns, and the member payload must
    // not grow one either: that would bypass the owner's profile_visibility
    // setting. A failed fetch leaves userProfile null -> nothing painted.
    let userProfile = null;
    try {
        if (typeof PlexiAPI.getUserProfile === 'function') {
            const profileResult = await PlexiAPI.getUserProfile(userId);
            if (!profileResult.error) {
                userProfile = profileResult;
            }
        }
    } catch (e) {
        console.warn('Failed to fetch user profile:', e);
    }
    
    // Fetch user features (badges, tier)
    let userFeatures = null;
    try {
        // For own profile, use the features endpoint
        if (String(userId) === String(AppState.currentUser?.id)) {
            const featuresResult = await PlexiAPI.getMyFeatures();
            if (!featuresResult.error) {
                userFeatures = featuresResult;
            }
        } else if (userData.features) {
            // Use features returned in getUser if available
            userFeatures = userData.features;
        } else if (userData.badges) {
            // Fallback: build a features-like object from userData.badges
            userFeatures = { badges: userData.badges };
        }
    } catch (e) {
        console.warn('Failed to fetch user features:', e);
    }
    
    // Badge display mapping (sync with backend models.py)
    const BADGE_MAP = {
        "alpha_tester": { display_name: "Alpha Tester", icon: '<i class="ph ph-flask"></i>', color: "#9333ea" },
        "early_supporter": { display_name: "Early Supporter", icon: '<i class="ph ph-diamond"></i>', color: "#06b6d4" },
        "staff": { display_name: "Staff", icon: '<i class="ph ph-lightning"></i>', color: "#ef4444" },
        "verified": { display_name: "Verified", icon: '<i class="ph ph-check"></i>', color: "#22c55e" },
        "bug_hunter": { display_name: "Bug Hunter", icon: '<i class="ph ph-bug"></i>', color: "#84cc16" },
        "contributor": { display_name: "Contributor", icon: '<i class="ph ph-wrench"></i>', color: "#3b82f6" },
        "moderator": { display_name: "Moderator", icon: '<i class="ph ph-shield"></i>', color: "#8b5cf6" },
        "partner": { display_name: "Partner", icon: '<i class="ph ph-handshake"></i>', color: "#ec4899" }
    };

    // Use the existing modal from app.html
    const modal = document.getElementById('user-profile-modal');
    if (!modal) {
        console.error('Profile modal not found');
        return;
    }
    
    // Populate profile avatar with initials fallback
    const avatar = modal.querySelector('#profile-avatar');
    if (avatar) {
        window.renderAvatar(avatar, { ...userData, id: userId }, true);
    }
    
    // Populate presence dot
    const presenceDot = modal.querySelector('#profile-presence-dot');
    if (presenceDot) {
        const status = normalizePresenceStatus(presenceData.status);
        presenceDot.className = `profile-presence-dot ${status}`;
    }
    
    // Populate username
    const usernameEl = modal.querySelector('#profile-username');
    if (usernameEl) {
        usernameEl.textContent = userData.nickname || userData.username || 'Unknown User';
    }

    // Populate pronouns next to the display name (hidden when unset or
    // withheld by the profile visibility projection; also clears any value
    // left over from the previously viewed user).
    syncProfilePronouns(modal.querySelector('#profile-pronouns'), userProfile);
    syncProfileAccent(modal.querySelector('#profile-avatar'), userProfile);
    startProfileLocalTimeRefresh(
        modal.querySelector('#profile-local-time'),
        userProfile
    );
    
    // Populate user ID
    const userIdEl = modal.querySelector('#profile-user-id');
    if (userIdEl) {
        userIdEl.textContent = `ID: ${userId}`;
    }
    
    // Populate status
    const statusEl = modal.querySelector('#profile-status');
    if (statusEl) {
        const status = normalizePresenceStatus(presenceData.status);
        const statusText = presenceData.custom_status || 
                          (status === 'online' ? 'Online' : 
                           status === 'idle' ? 'Away' : 
                           status === 'dnd' ? 'Do Not Disturb' : 'Offline');
        const statusEmoji = typeof presenceData.custom_emoji === 'string'
            ? presenceData.custom_emoji.trim() : '';
        statusEl.textContent = statusEmoji ? `${statusEmoji} ${statusText}` : statusText;
        statusEl.className = `profile-status ${status}`;
    }
    
    // Populate created at (Unix milliseconds from the REST API). The modal
    // element is reused across opens, so clear the previous user's join date
    // first: it used to be written only when created_at was present, which
    // left the last viewed user's date on screen after a failed or partial
    // getUser for the next one.
    const createdAtEl = modal.querySelector('#profile-created-at');
    if (createdAtEl) createdAtEl.textContent = '';
    if (createdAtEl && userData.created_at) {
        // created_at is Unix milliseconds; tolerate a seconds value from an
        // older response by scaling anything below the millisecond boundary,
        // and coerce digit-only strings (new Date('1704067200000') is
        // Invalid Date while the numeric form is valid).
        let createdAt = userData.created_at;
        // ISO strings and epoch numbers both arrive here. A missing or
        // unparsable created_at used to fall through `undefined < 1e10`
        // (false) into new Date(undefined), and the profile sheet then showed
        // "Invalid Date" as if it were a real join date.
        if (typeof createdAt === 'string') {
            createdAt = /^\d+$/.test(createdAt) ? Number(createdAt) : Date.parse(createdAt);
        }
        let timestamp = Number(createdAt);
        if (Number.isFinite(timestamp) && timestamp > 0 && timestamp < 10000000000) {
            timestamp *= 1000;
        }
        const date = new Date(timestamp);
        createdAtEl.textContent = Number.isFinite(date.getTime())
            ? date.toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            })
            : 'Unknown';
    }
    
    // Populate badges with tier limits tooltip
    const badgesEl = modal.querySelector('#profile-badges');
    if (badgesEl) {
        const hasTierLimits = Boolean(userFeatures?.tier_limits);
        if (userFeatures && userFeatures.badges && userFeatures.badges.length > 0) {
            badgesEl.innerHTML = userFeatures.badges.map(badge => {
                // Normalize badge to object with display info
                const isString = typeof badge === 'string';
                const name = isString ? badge : (badge.name || badge);
                const known = BADGE_MAP[name];
                const info = known || {
                    display_name: isString ? name.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) : (badge.display_name || name),
                    color: isString ? '#6b7280' : (badge.color || '#6b7280')
                };
                // Only hardcoded entries carry trusted icon markup. A
                // server-provided `icon` is untrusted text (emoji or URL):
                // escape it so markup in the value renders inert instead of
                // becoming live HTML (stored XSS via getUser/getMyFeatures).
                // Unknown string badges and object badges without an icon
                // keep the default tag glyph.
                const iconHtml = known
                    ? known.icon
                    : (isString || !badge.icon
                        ? '<i class="ph ph-tag"></i>'
                        : escapeHtml(badge.icon));

                const tooltipAttrs = hasTierLimits
                    ? ' tabindex="0" role="button"'
                    : '';
                return `
                    <span class="profile-badge"${tooltipAttrs}
                          data-badge-name="${escapeAttribute(name)}"
                          style="--badge-color: ${sanitizeCssColor(info.color)}">
                        <span class="badge-icon">${iconHtml}</span>
                        <span class="badge-name">${escapeHtml(info.display_name)}</span>
                    </span>
                `;
            }).join('');
            badgesEl.classList.remove('hidden');
            
            // Hover AND keyboard handlers; Escape is handled on the document.
            if (hasTierLimits) {
                badgesEl.querySelectorAll('.profile-badge').forEach(badgeEl => {
                    const show = (e) => showTierLimitsTooltip(e, userFeatures.tier, userFeatures.tier_limits);
                    badgeEl.addEventListener('mouseenter', show);
                    badgeEl.addEventListener('mouseleave', hideTierLimitsTooltip);
                    badgeEl.addEventListener('focusin', show);
                    badgeEl.addEventListener('focusout', hideTierLimitsTooltip);
                });
            }
        } else {
            badgesEl.innerHTML = '';
            badgesEl.classList.add('hidden');
        }
    }
    
    // Setup actions. The modal is shared with the friends profile sheet, so
    // the same relationship matrix applies here: offer only what the viewer
    // may do for this user. This used to know only "self" and "friend", so a
    // blocked user was offered Message/Add Friend and an already-pending
    // request was offered Add Friend again -- re-rendering the friend action
    // while one was in flight.
    const actionsEl = modal.querySelector('#profile-actions');
    if (actionsEl) {
        const isSelf = String(userId) === String(AppState.currentUser?.id);
        const relationshipStatus = AppState.relationships?.find(
            r => String(r.user_id) === String(userId)
        )?.status;

        if (isSelf) {
            actionsEl.innerHTML = '<span class="profile-self-label">This is you</span>';
        } else {
            // One entry per action, rendered once from this single list: the
            // markup and the handlers cannot disagree, and the same action
            // cannot be mounted twice.
            const actions = [];
            if (relationshipStatus === 'blocked') {
                actions.push({ id: 'profile-unblock-btn', className: 'btn btn-secondary', label: 'Unblock', run: () => unblockUser(userId) });
            } else if (relationshipStatus === 'pending_incoming') {
                actions.push({ id: 'profile-accept-btn', className: 'btn btn-primary', label: 'Accept Request', run: () => acceptFriendRequest(userId) });
                actions.push({ id: 'profile-decline-btn', className: 'btn btn-secondary', label: 'Decline', run: () => declineFriendRequest(userId) });
            } else if (relationshipStatus === 'pending_outgoing') {
                actions.push({ id: 'profile-cancel-btn', className: 'btn btn-secondary', label: 'Cancel Request', run: () => cancelFriendRequest(userId) });
            } else {
                actions.push({ id: 'profile-message-btn', className: 'btn btn-primary', label: 'Message', run: () => openDM(userId) });
                if (relationshipStatus !== 'friend') {
                    actions.push({ id: 'profile-add-friend-btn', className: 'btn btn-secondary', label: 'Add Friend', run: () => window.sendFriendRequest(userId) });
                }
            }

            // The copy control stays literal markup: its accessible name
            // ("Copy user ID") is pinned by copy-control-accessible-names.
            actionsEl.innerHTML = actions
                .map(action => `<button class="${action.className}" id="${action.id}">${action.label}</button>`)
                .join('')
                + '<button class="btn btn-secondary" id="profile-copy-id-btn">Copy user ID</button>';
            actions.forEach(action => {
                document.getElementById(action.id)?.addEventListener('click', () => {
                    closeModal('user-profile-modal');
                    action.run();
                });
            });
            document.getElementById('profile-copy-id-btn')?.addEventListener('click', () => {
                window.copyToClipboard(String(userId), 'User ID copied');
            });
        }
    }
    
    // Private note section (other users only; hidden for self inside).
    // Fire-and-forget: it never blocks or fails the member profile render.
    void initProfilePrivateNote(userId);

    openModal('user-profile-modal');
}

async function kickMember(userId) {
    if (!AppState.currentServer) return;

    const reason = prompt('Reason for kick (optional):');
    // prompt() returns null on Cancel/Esc. Without this guard `reason || null`
    // below collapses a cancel into a reason-less kick, so backing out of the
    // dialog still irreversibly removes the member. An empty string is a
    // confirmed (reason-less) kick and proceeds.
    if (reason === null) return;

    const result = await PlexiAPI.kickMember(AppState.currentServer.id, userId, reason || null);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 403) errorMsg = 'You do not have permission to kick members';
        else if (result.error.code === 404) errorMsg = 'Member not found';
        
        window.showToast(errorMsg, 'error');
        return;
    }
    
    window.showToast('Member kicked', 'success');
    await loadMembers(AppState.currentServer.id);
}

async function banMember(userId) {
    if (!AppState.currentServer) return;

    const reason = prompt('Reason for ban (optional):');
    // As in kickMember: null means the reason prompt was cancelled, so abort
    // instead of collapsing it into a reason-less ban.
    if (reason === null) return;
    // Confirm the ban itself. This prompt used to ask whether to delete the
    // last 7 days of messages, but the server rejects a non-zero
    // delete_message_days (message purge on ban is not supported), so
    // answering Yes made the ban fail outright while Cancel still banned.
    // Cancel here aborts, as a confirmation's Cancel should.
    if (!confirm('Ban this member from the server? Their messages will be kept.')) return;

    const result = await PlexiAPI.banMember(AppState.currentServer.id, userId, reason || null, 0);
    if (result.error) {
        let errorMsg = result.error.message;
        if (result.error.code === 403) errorMsg = 'You do not have permission to ban members';
        else if (result.error.code === 404) errorMsg = 'Member not found';
        
        window.showToast(errorMsg, 'error');
        return;
    }
    
    window.showToast('Member banned', 'success');
    await loadMembers(AppState.currentServer.id);
}

async function unbanMember(userId) {
    if (!AppState.currentServer) return;
    
    const result = await PlexiAPI.unbanMember(AppState.currentServer.id, userId);
    if (result.error) {
        window.showToast('Failed to unban member: ' + result.error.message, 'error');
        return;
    }
    
    window.showToast('Member unbanned', 'success');
}

async function viewBanList() {
    if (!AppState.currentServer) return;
    
    const result = await PlexiAPI.getBans(AppState.currentServer.id);
    if (result.error) {
        window.showToast('Failed to load ban list: ' + result.error.message, 'error');
        return;
    }
    
    const bans = Array.isArray(result) ? result : [];
    
    if (bans.length === 0) {
        window.showToast('No banned users', 'info');
        return;
    }
    
    window.showToast(`${bans.length} banned user(s)`, 'info');
}

function handleMemberAdd(data) {
    // Accept both the nested member shape ({guild_id, user: {...}}) and the
    // flat shape ({server_id, user_id, username}) that the gateway's shared
    // event builders emit — same tolerance handleMemberUpdate/Remove use for
    // the user id.
    const serverId = data.guild_id || data.server_id || AppState.currentServer?.id;
    if (!serverId || !AppState.members[serverId]) return;
    
    const userId = String(data.user?.id || data.user_id || data.id || '');
    if (!userId) return;
    if (!AppState.members[serverId].find(m => String(m.user_id || m.id) === userId)) {
        AppState.members[serverId].push({
            user_id: userId,
            username: data.user?.username || data.username,
            nickname: data.nick,
            roles: data.roles || [],
            joined_at: data.joined_at,
            presence: data.presence
        });
        
        if (AppState.currentServer?.id === serverId) {
            renderMembersList(serverId);
        }
    }
}

function handleMemberUpdate(data) {
    const serverId = data.guild_id || AppState.currentServer?.id;
    if (!serverId || !AppState.members[serverId]) return;
    
    const userId = String(data.user?.id || data.user_id || data.id || '');
    const index = AppState.members[serverId].findIndex(m => String(m.user_id || m.id) === userId);
    if (index !== -1) {
        const patch = {};
        if (data.nick !== undefined) patch.nickname = data.nick;
        if (Array.isArray(data.roles)) patch.roles = data.roles;
        if (data.user?.username !== undefined) patch.username = data.user.username;
        AppState.members[serverId][index] = { ...AppState.members[serverId][index], ...patch };
        
        if (AppState.currentServer?.id === serverId) {
            renderMembersList(serverId);
            
            // If the updated member is the current user, update input status (timeouts)
            if (String(data.user?.id || data.user_id || data.id || '') === String(AppState.currentUser?.id)) {
                if (typeof updateMessageInputStatus === 'function') {
                    updateMessageInputStatus();
                }
            }
        }
    }
}

function handleMemberRemove(data) {
    const serverId = data.guild_id || AppState.currentServer?.id;
    const userId = String(data.user?.id || data.user_id || data.id || '');

    // A self-kick withdraws this account's server membership, and the Stash
    // manager gates every server-scoped preview/download on that membership.
    // Fail closed: drop cached signed capability URLs (and the server's cached
    // member/server-icon images) before any early return. Removing ANOTHER
    // member changes nothing for us, so must not invalidate our cache.
    if (userId && userId === String(AppState.currentUser?.id)) {
        try { globalThis.window?.invalidateStashCapability?.(); } catch { /* no Stash UI */ }
        try { globalThis.window?.revokeAvatarCaches?.(); } catch { /* no avatar UI */ }
    }

    if (!serverId || !AppState.members[serverId]) return;
    if (!userId) return;
    AppState.members[serverId] = AppState.members[serverId].filter(m => String(m.user_id || m.id) !== userId);
    
    if (AppState.currentServer?.id === serverId) {
        renderMembersList(serverId);
    }
}

// ==================== Tier Limits Tooltip ====================

let tierTooltipBadge = null;
const tierTooltipDismissal = createTooltipDismissal(() => hideTierLimitsTooltip());

/**
 * Show tooltip with tier limits when hovering over a badge
 */
function showTierLimitsTooltip(event, tierName, tierLimits) {
    // Remove any existing tooltip
    hideTierLimitsTooltip();
    
    const tooltip = document.createElement('div');
    tooltip.id = 'tier-limits-tooltip';
    tooltip.className = 'tier-limits-tooltip';
    
    // Format the tier limits for display
    const limitLabels = {
        max_voice_minutes_per_day: 'Voice (daily)',
        max_video_minutes_per_day: 'Video (daily)',
        max_file_uploads_per_day: 'File uploads (daily)',
        max_file_size_mb: 'Max file size',
        max_servers: 'Max servers',
        max_message_length: 'Message length',
        max_reactions_per_message: 'Reactions per message',
        max_pins_per_channel: 'Pins per channel',
        custom_emoji_slots: 'Custom emoji slots'
    };
    
    const formatValue = (key, value) => {
        // tier_limits comes from the server (getUser/getMyFeatures). Coerce to
        // a finite number first: a string such as `<img src=x onerror=...>`
        // used to flow through value.toLocaleString() (a no-op on strings)
        // straight into the innerHTML below as live markup. Non-numeric
        // values now render as a harmless dash.
        const n = Number(value);
        if (!Number.isFinite(n)) return '—';
        if (n === -1) return 'Unlimited';
        if (key === 'max_file_size_mb') return `${n} MB`;
        if (key.includes('minutes')) return `${n} min`;
        return n.toLocaleString();
    };
    
    let limitsHtml = '';
    for (const [key, label] of Object.entries(limitLabels)) {
        if (tierLimits[key] !== undefined) {
            const value = formatValue(key, tierLimits[key]);
            const isUnlimited = tierLimits[key] === -1;
            limitsHtml += `
                <div class="tier-limit-row ${isUnlimited ? 'unlimited' : ''}">
                    <span class="tier-limit-label">${label}</span>
                    <span class="tier-limit-value">${escapeHtml(value)}</span>
                </div>
            `;
        }
    }
    
    tooltip.innerHTML = `
        <div class="tier-tooltip-header">
            <span class="tier-tooltip-icon"><i class="ph ph-star"></i></span>
            <span class="tier-tooltip-name">${escapeHtml(tierName || 'Standard')} Tier</span>
        </div>
        <div class="tier-tooltip-subtitle">Rate Limits & Features</div>
        <div class="tier-limits-list">
            ${limitsHtml}
        </div>
    `;
    
    document.body.appendChild(tooltip);
    tierTooltipDismissal.attach();

    // The bubble only exists while it is visible. Wire the trigger link now
    // and drop it on hide so aria-describedby never references a missing node.
    const trigger = event.target?.closest?.('.profile-badge') || event.target;
    if (trigger) {
        trigger.setAttribute('aria-describedby', 'tier-limits-tooltip');
        tierTooltipBadge = trigger;
    }
    
    // Position the tooltip below the badge, clamped into the viewport with the
    // same resolver the shared tooltip uses (10px edge inset here).
    const rect = event.target.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const { left, top } = resolveTooltipPosition(
        { left: rect.left, top: rect.top, width: rect.width, height: rect.height, bottom: rect.bottom },
        { width: tooltipRect.width, height: tooltipRect.height },
        'bottom',
        { width: window.innerWidth, height: window.innerHeight },
        10,
    );
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
    tooltip.classList.add('visible');
}

/**
 * Hide the tier limits tooltip
 */
function hideTierLimitsTooltip() {
    tierTooltipDismissal.detach();
    if (tierTooltipBadge) {
        const kept = (tierTooltipBadge.getAttribute('aria-describedby') || '')
            .split(/\s+/)
            .filter((id) => id && id !== 'tier-limits-tooltip');
        if (kept.length) tierTooltipBadge.setAttribute('aria-describedby', kept.join(' '));
        else tierTooltipBadge.removeAttribute('aria-describedby');
        tierTooltipBadge = null;
    }
    const tooltip = document.getElementById('tier-limits-tooltip');
    if (tooltip) {
        tooltip.remove();
    }
}

window.normalizePresenceStatus = normalizePresenceStatus;
window.openMemberRolesModal = openMemberRolesModal;
window.loadMembers = loadMembers;
window.renderMembersList = renderMembersList;
window.showMemberProfile = showMemberProfile;
window.handleMembersChunk = handleMembersChunk;
window.unbanMember = unbanMember;
window.viewBanList = viewBanList;
window.handleMemberAdd = handleMemberAdd;
window.handleMemberUpdate = handleMemberUpdate;
window.handleMemberRemove = handleMemberRemove;
