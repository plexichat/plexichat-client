import { getAuthenticatedMediaUrl } from './ui/media.js';
// These must be the statically imported implementations, not the mutable
// `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl` globals
// installed by ui/index.js. A page script or DOM clobbering can overwrite those
// globals with identity functions; the dropdown below then interpolated a
// server-controlled avatar_url into `style="background-image: url("...")"`
// with a quote breakout (stored XSS), and mention display names were emitted
// raw. Importing the helpers keeps every sink safe regardless of global state.
import { escapeHtml, escapeAttribute, sanitizeUrl } from './ui/sanitize.js';
import { getMentionableUsersView, invalidateMentionableUsers } from './mentions-view.js';
/**
 * Plexichat Mentions System
 * Handles @mentions with autocomplete
 */

// Gateway state changes (member add/update/remove, channel switch, presence)
// can change the mentionable roster. The version key already guarantees a
// stale view is never served; dropping entries at the batch boundary keeps the
// memo small and makes the invalidation eager rather than lazy.
if (typeof window !== 'undefined' && window.StateBatching
    && typeof window.StateBatching.onStateBatch === 'function') {
  window.StateBatching.onStateBatch(() => invalidateMentionableUsers());
}

var MentionAutocomplete = window.MentionAutocomplete || {
    isVisible: false,
    selectedIndex: 0,
    matches: [],
    mentionStart: -1,
    
    /**
     * Get all mentionable users (server members, DM participants, and friends).
     *
     * The derivation is owned by mentions-view.js and memoized on a version of
     * exactly the state it reads. Repeated searches while the roster is
     * unchanged reuse the identical array instead of rebuilding a Map of every
     * member on every keystroke.
     */
    getMentionableUsers() {
        const channel = AppState.currentChannel;
        return getMentionableUsersView({
            currentServerId: AppState.currentServer?.id,
            currentChannelId: channel?.id,
            channelType: channel?.channel_type,
            currentChannel: channel,
            membersForServer: AppState.currentServer?.id
                ? (AppState.members?.[AppState.currentServer.id] || [])
                : [],
            conversations: AppState.conversations || [],
            currentUserId: AppState.currentUser?.id,
        });
    },
    
    /**
     * Search for users matching query
     */
    search(query) {
        const users = this.getMentionableUsers();
        const q = query.toLowerCase();
        
        const all = users.filter(u =>
u.username?.toLowerCase().includes(q)
);
// The popup renders only the first 8 matches; keep the true count so its
// options can announce the full result set.
this.matchTotal = all.length;
return all.slice(0, 8); // Limit to 8 results
    },
    
    /**
     * Show autocomplete dropdown
     */
    show(input, matches) {
        console.warn(`[MentionAutocomplete.show] Showing for ${matches.length} matches`);
        this.matches = matches;
        this.selectedIndex = 0;
        // With zero matches the dropdown is only informational feedback
        // ("No users found"). There is nothing to select, so leave the
        // suggestion list inactive: the composer's keydown handler must not
        // swallow Enter / arrow keys while no row can be confirmed.
        this.isVisible = matches.length > 0;
        this.input = input;

        // Focus stays in the composer while the list is open, so the input
        // owns the combobox role and drives the associated listbox.
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        // With no matches the dropdown only renders the informational
        // "No users found" status: isVisible stays false and no option can be
        // confirmed. Keep aria-expanded in sync with that inactive suggestion
        // list instead of announcing the combobox as open.
        input.setAttribute('aria-expanded', matches.length > 0 ? 'true' : 'false');

        let dropdown = document.getElementById('mention-autocomplete');
        if (!dropdown) {
            dropdown = document.createElement('div');
            dropdown.id = 'mention-autocomplete';
            dropdown.className = 'mention-autocomplete';
            dropdown.setAttribute('role', 'listbox');
            dropdown.setAttribute('aria-label', 'Mentions');
            document.body.appendChild(dropdown);
        }
        input.setAttribute('aria-controls', dropdown.id);
        
        // Position near input
        const inputRect = input.getBoundingClientRect();
        const bottomOffset = window.innerHeight - inputRect.top + 8;
        
        dropdown.style.left = `${Math.max(8, inputRect.left)}px`;
        dropdown.style.bottom = `${bottomOffset}px`;
        dropdown.style.width = `${Math.min(300, inputRect.width)}px`;
        dropdown.style.display = 'block'; // Ensure it's not display: none
        
        this.render();
        this.updateSelection();
        dropdown.classList.remove('hidden');
        
        // Ensure it's within viewport bounds
        const dropdownRect = dropdown.getBoundingClientRect();
        if (dropdownRect.right > window.innerWidth) {
            dropdown.style.left = `${window.innerWidth - dropdownRect.width - 8}px`;
        }
    },
    
    /**
     * Hide autocomplete dropdown
     */
    hide() {
        this.isVisible = false;
this.matches = [];
this.selectedIndex = 0;
this.mentionStart = -1;
this.matchTotal = 0;
// A dismissed suggestion list must be reopenable by retyping the very same
// query. handleMentionInput() skips searches whose query equals the last one
// it deduplicated; without clearing that cache here, Escape / blur / a switch
// to a slash query leaves the old query pinned and the identical @mention that
// follows never renders suggestions again (or announces a combobox state).
_lastMentionQuery = null;
// Dismissal (Escape, blur, a slash query, or a channel switch swapping the
// shared textarea's draft) must also cancel a search debounce scheduled just
// before it. Without this the pending timer fires after hide() and resurrects
// the dropdown -- with the outgoing channel's matches/mentionStart -- over
// text the user has already dismissed or navigated away from.
if (_mentionSearchTimer !== null) {
    clearTimeout(_mentionSearchTimer);
    _mentionSearchTimer = null;
}

        const input = this.input;
        if (input) {
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
        }

        const dropdown = document.getElementById('mention-autocomplete');
        dropdown?.classList.add('hidden');
    },
    
    /**
     * Render the dropdown content
     */
    render() {
        const dropdown = document.getElementById('mention-autocomplete');
        if (!dropdown) return;
        
        if (this.matches.length === 0) {
            dropdown.innerHTML = '<div class="mention-empty" role="status">No users found</div>';
            return;
        }
        
        const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? ''));

        dropdown.innerHTML = this.matches.map((user, i) => {
            const rawAvatarUrl = getAuthenticatedMediaUrl(user.avatar_url);
            const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
            const safeUrl = typeof sanitizeUrl === 'function' ? sanitizeUrl : (typeof window.sanitizeUrl === 'function' ? window.sanitizeUrl : (v) => String(v ?? ''));
            const sanitizedAvatar = rawAvatarUrl ? safeUrl(rawAvatarUrl, ['http:', 'https:', 'blob:']) : '';
            const safeAvatarUrl = sanitizedAvatar && /^(https?:|blob:)/i.test(sanitizedAvatar) ? escAttr(sanitizedAvatar) : '';
            const avatarStyle = user.avatar_url && safeAvatarUrl
                ? `background-image: url("${safeAvatarUrl}"); background-size: cover;`
                : `background: ${getAvatarColor(user.id)};`;
            
            return `
                <div class="mention-item ${i === this.selectedIndex ? 'selected' : ''}" 
                     id="mention-option-${i}"
                     role="option"
aria-setsize="${Number(this.matchTotal) || this.matches.length}"
aria-posinset="${i + 1}"
aria-selected="${i === this.selectedIndex ? 'true' : 'false'}"
                     data-index="${i}" data-user-id="${escAttr(String(user.id ?? ''))}" data-username="${escAttr(String(user.username ?? ''))}">
                    <div class="mention-avatar" style="${escAttr(avatarStyle)}"></div>
                    <span class="mention-username">${escHtml(user.username)}</span>
                </div>
            `;
        }).join('');
        
        // Add click handlers
        dropdown.querySelectorAll('.mention-item').forEach(item => {
            item.addEventListener('click', () => {
                this.selectedIndex = parseInt(item.dataset.index);
                const input = document.getElementById('message-input');
                if (input) this.confirmSelection(input);
            });
            
            item.addEventListener('mouseenter', () => {
                this.selectedIndex = parseInt(item.dataset.index);
                // Selection changes never alter row content. Rebuilding the
                // whole dropdown here re-escaped every username/avatar URL and
                // re-bound a listener pair per row on every hover; patch the
                // selected class/aria in place instead.
                this.updateSelection();
            });
        });
    },

    /**
     * Reflect `selectedIndex` onto the already-rendered rows.
     *
     * Hovering a row or pressing an arrow key only moves the highlight — the
     * match list and its sanitized markup are unchanged. Touching just the two
     * attributes we own keeps the escape bridge / URL guards intact (no markup
     * is regenerated) and avoids discarding and re-attaching all row listeners
     * on each keystroke-repeat. Missing dropdown or stale rows is a no-op.
     */
    updateSelection() {
        const dropdown = document.getElementById('mention-autocomplete');
        if (!dropdown) return;
        const rows = [...dropdown.querySelectorAll('.mention-item')];
        rows.forEach(item => {
            const isSelected = Number(item.dataset.index) === this.selectedIndex;
            item.classList.toggle('selected', isSelected);
            item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        });
        // The combobox's active descendant must follow the highlight (hover or
        // arrow key). With no selectable rows, announce no active option.
        const input = this.input;
        if (!input) return;
        const active = rows.find(item => Number(item.dataset.index) === this.selectedIndex);
        if (this.matches.length > 0 && active) {
            input.setAttribute('aria-activedescendant', active.id);
            // Keep the highlighted option in view while focus/caret stays in
            // the composer input. `nearest` scrolls only as far as needed and
            // never jumps the page or moves focus out of the combobox.
            if (typeof active.scrollIntoView === 'function') {
                active.scrollIntoView({ block: 'nearest' });
            }
        } else {
            input.removeAttribute('aria-activedescendant');
        }
    },
    
    /**
     * Select next item
     */
    selectNext() {
        if (this.matches.length === 0) return;
        this.selectedIndex = (this.selectedIndex + 1) % this.matches.length;
        this.updateSelection();
    },
    
    /**
     * Select previous item
     */
    selectPrev() {
        if (this.matches.length === 0) return;
        this.selectedIndex = (this.selectedIndex - 1 + this.matches.length) % this.matches.length;
        this.updateSelection();
    },
    
    /**
     * Check if there's a valid selection
     */
    hasSelection() {
        return this.matches.length > 0 && this.selectedIndex >= 0;
    },
    
    /**
     * Confirm the current selection
     */
    confirmSelection(input) {
        if (!this.hasSelection()) return;
        
        const user = this.matches[this.selectedIndex];
        if (!user) return;
        
        const value = input.value || '';
        // mentionStart is reset to -1 by hide(). A click that lands after the
        // dropdown closed (blur hides it) used to slice with substring(0, -1),
        // which drops the last typed character and appends the mention to the
        // end of the message instead of replacing the typed query.
        const mentionStart = this.mentionStart;
        if (!Number.isInteger(mentionStart) || mentionStart < 0 || mentionStart > value.length) return;

        // The caret can move while the list stays open: a click elsewhere in
        // the composer, Home/End or the arrow keys fire no `input` event, so
        // mentionStart still points at the @ the suggestion was computed for.
        // Splicing from there to the *live* caret used to delete every word in
        // between ('hi @al there' + click at the end + Enter -> 'hi <@42> '),
        // and a forward selection (Home, Shift+End) was left behind and
        // duplicated ('<@42> @ali'). Only confirm while the span between the
        // stored @ and the caret is still a single-token @query; otherwise
        // dismiss the stale list and leave the message untouched.
        const selStart = input.selectionStart == null ? value.length : input.selectionStart;
        const selEnd = input.selectionEnd == null ? selStart : input.selectionEnd;
        const cursor = Math.max(selStart, selEnd);
        if (
            cursor <= mentionStart ||
            value[mentionStart] !== '@' ||
            /\s/.test(value.substring(mentionStart + 1, cursor))
        ) {
            this.hide();
            return;
        }

        const beforeMention = value.substring(0, mentionStart);
        const afterCursor = value.substring(cursor);
        
        // Insert mention format: <@user_id>
        const mention = `<@${user.id}> `;
        input.value = beforeMention + mention + afterCursor;
        
        // Move cursor after mention
        const newPos = beforeMention.length + mention.length;
        input.setSelectionRange(newPos, newPos);
        input.focus();
        
        this.hide();
    }
};

/**
 * Handle input changes for mention detection
 */
let _mentionSearchTimer = null;
let _lastMentionQuery = null;

function handleMentionInput(input) {
    const value = input.value;
    const cursorPos = input.selectionStart;

    // Find @ before cursor
    let atPos = -1;
    for (let i = cursorPos - 1; i >= 0; i--) {
        if (value[i] === '@') {
            // Check if it's at start or after whitespace
            if (i === 0 || /\s/.test(value[i - 1])) {
                atPos = i;
                break;
            }
        }
        // Stop if we hit whitespace before finding @
        if (/\s/.test(value[i])) break;
    }

    if (atPos === -1) {
        // No log here to avoid noise on every keystroke
        MentionAutocomplete.hide();
        _lastMentionQuery = null;
        return;
    }

    // Get the query after @
    const query = value.substring(atPos + 1, cursorPos);

    // Don't show if query contains space
    if (query.includes(' ')) {
        MentionAutocomplete.hide();
        _lastMentionQuery = null;
        return;
    }

    // search() scans the loaded member list; coalesce bursts of keystrokes and
    // skip the work when the query has not changed.
    if (query === _lastMentionQuery) return;
    _lastMentionQuery = query;
    if (_mentionSearchTimer !== null) clearTimeout(_mentionSearchTimer);
    _mentionSearchTimer = setTimeout(() => {
        _mentionSearchTimer = null;
        MentionAutocomplete.mentionStart = atPos;
        const matches = MentionAutocomplete.search(query);
        // Always show the dropdown, even with no matches: render() renders the
        // "No users found" empty state so the user gets feedback instead of
        // the popup silently vanishing. show() keeps isVisible false for an
        // empty list, so Enter / arrows still behave normally.
        MentionAutocomplete.show(input, matches);
    }, 60);
}
window.MentionAutocomplete = MentionAutocomplete;

/**
 * Bounded memoization for the per-render mention work.
 *
 * A message body is rendered again on every presence / relationship / live
 * update pass, so the same mention tokens are detected, resolved, escaped and
 * assembled over and over. The caches below are bounded LRUs: a hostile roster
 * or a stream of unique messages cannot grow them without limit, while the
 * small set of hot messages keeps hitting. Only already-validated values are
 * stored — the canonical escaper still runs on every escape-cache miss — and
 * every key carries all of its inputs (the active escaper, the server, the
 * current user and every resolved name/role), so a rename, server switch or
 * relationship change can never serve stale markup.
 */
const MENTION_RENDER_CACHE_CAP = 256;
const mentionDetectCache = new Map();
const mentionEscapeCache = new Map();
const mentionRenderCache = new Map();

/** Diagnostics: how many detections / escapes / render bodies actually ran.
 * `resolveSteps` counts roster entries examined while resolving mention names;
 * it is the signal the perf regression uses to pin the linear-scan fix. */
const mentionRenderComputes = { detects: 0, escapes: 0, count: 0, resolveSteps: 0 };

function _memoDerive(cache, key, compute) {
    if (cache.has(key)) {
        const value = cache.get(key);
        // Refresh recency without mutating the (immutable) cached value.
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    const value = compute();
    if (cache.size >= MENTION_RENDER_CACHE_CAP) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, value);
    return value;
}

/** Collision-free key from every input part (length-prefixed encoding). */
function _renderKey(...parts) {
    return parts
        .map(function (part) { return String(part == null ? '' : part); })
        .map(function (part) { return part.length + ':' + part; })
        .join('|');
}

// Stable identity escape so the fallback escaper does not get a fresh cache id
// on every call (no source value is ever logged or echoed).
const _identityEscape = (v) => String(v ?? '');

/** Opaque, stable id per escaper function (counts, never echoes, a value). */
const _escaperIds = new WeakMap();
let _escaperSeq = 0;
function _escaperId(fn) {
    if (typeof fn !== 'function') return 'none';
    if (!_escaperIds.has(fn)) _escaperIds.set(fn, ++_escaperSeq);
    return String(_escaperIds.get(fn));
}

// Match <@user_id>, <@!user_id>, <@&role_id> patterns. Supports both escaped
// (&lt;...&gt;) and unescaped (<...>) tags — unchanged from the original gate.
const MENTION_RE = /(?:&lt;|<)@(!|&)?(\d+)(?:&gt;|>)/g;

/** Detect (and memoize by content) the mention tokens present in a message. */
let _contentSeq = 0;
function _detectMentions(content) {
    // The id is a short stand-in for the (possibly very long) message body, so
    // the render cache below never has to re-hash/relocate the whole body on a
    // hit — only this one content-keyed lookup does.
    return _memoDerive(mentionDetectCache, content, function () {
        mentionRenderComputes.detects += 1;
        const tokens = [];
        content.replace(MENTION_RE, function (match, prefix, id) {
            tokens.push([prefix || '', id]);
            return match;
        });
        return { id: ++_contentSeq, tokens: tokens };
    });
}

/** Escape a display name once per distinct (escaper, name) pair. */
function _escapeName(escHtml, value) {
    return _memoDerive(mentionEscapeCache, _renderKey(_escaperId(escHtml), value), function () {
        mentionRenderComputes.escapes += 1;
        return escHtml(value);
    });
}

/**
 * Render mentions in message content
 * Converts <@user_id> or <@!user_id> to styled mention spans
 */
function renderMentions(content) {
    if (!content) return content;

    // Detection is pure in `content` and cached, so re-renders skip the regex.
    const detected = _detectMentions(content);
    const tokens = detected.tokens;
    if (tokens.length === 0) return content;

    const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : _identityEscape);

    const serverId = AppState.currentServer?.id;
    const serverKey = serverId == null ? '' : String(serverId);
    const meId = String(AppState.currentUser?.id ?? '');
    const roles = (serverKey && AppState.roles?.[serverId]) || [];
    const members = (serverKey && AppState.members?.[serverId]) || [];
    const relationships = AppState.relationships || [];

    // Resolve every token with the very same lookups the renderer always did.
    // These resolved values are part of the render key, so a name / role /
    // relationship / current-user change always misses and rebuilds markup.
    //
    // The old path ran a linear `.find()` over the whole roster for *every*
    // token on *every* render (even memo hits, because the resolved names feed
    // the key): O(tokens x roster). Build one index per list per call instead
    // and look up in O(1), i.e. O(roster + tokens). The indexes are rebuilt from
    // the current AppState on each call, so a rename/removal/server/account
    // switch can never serve stale or cross-user names, and storing only the
    // first occurrence per id preserves `.find()`'s first-match-wins behaviour.
    // A single-token message keeps the direct scan - building three Maps would
    // cost more than it saves there.
    const useIndex = tokens.length > 1;
    const makeIndex = (list, keyOf) => {
        const map = new Map();
        if (Array.isArray(list)) {
            for (const item of list) {
                if (item == null) continue;
                mentionRenderComputes.resolveSteps += 1;
                const key = keyOf(item);
                if (!map.has(key)) map.set(key, item);
            }
        }
        return map;
    };
    const roleById = useIndex ? makeIndex(roles, (r) => String(r.id)) : null;
    const memberById = useIndex ? makeIndex(members, (m) => String(m.user_id || m.id)) : null;
    const relById = useIndex ? makeIndex(relationships, (r) => String(r.user_id)) : null;

    const resolved = tokens.map(function (token) {
        const prefix = token[0];
        const id = token[1];

        // Prefix '&' is a role mention.
        if (prefix === '&') {
            let roleName = null;
            const role = useIndex
                ? roleById.get(id)
                : roles.find(function (r) { mentionRenderComputes.resolveSteps += 1; return String(r.id) === id; });
            if (role) roleName = role.name;
            return { prefix: '&', id: id, displayName: roleName || `Role ${id}`, isMe: false };
        }

        // Otherwise it is a user mention (prefix is null or '!').
        let username = null;
        const member = useIndex
            ? memberById.get(id)
            : members.find(function (m) { mentionRenderComputes.resolveSteps += 1; return String(m.user_id || m.id) === id; });
        if (member) username = member.username || member.display_name;
        if (!username && relationships) {
            const rel = useIndex
                ? relById.get(id)
                : relationships.find(function (r) { mentionRenderComputes.resolveSteps += 1; return String(r.user_id) === id; });
            if (rel) username = rel.username;
        }
        if (!username && meId === id) username = AppState.currentUser.username;

        return {
            prefix: prefix,
            id: id,
            displayName: username || `User ${id}`,
            isMe: meId === id,
        };
    });

    // Key = short content id + every resolved input. Re-hashing the whole
    // message body on every hit would cost more than the work being saved.
    const keyParts = [String(detected.id), _escaperId(escHtml), serverKey, meId];
    for (const token of resolved) {
        keyParts.push(token.prefix, token.id, token.displayName, token.isMe ? '1' : '0');
    }
    const key = _renderKey(...keyParts);

    return _memoDerive(mentionRenderCache, key, function () {
        mentionRenderComputes.count += 1;
        let i = 0;
        return content.replace(MENTION_RE, function () {
            const token = resolved[i++];
            const safeName = _escapeName(escHtml, token.displayName);
            if (token.prefix === '&') {
                return `<span class="mention role-mention" data-role-id="${token.id}">@${safeName}</span>`;
            }
            return `<span class="mention ${token.isMe ? 'mention-me' : ''}" data-user-id="${token.id}">@${safeName}</span>`;
        });
    });
}

window.handleMentionInput = handleMentionInput;
window.renderMentions = renderMentions;
// Exposed for tests/benchmarks only; harmless in the browser module.
window.MENTION_RENDER_CACHE_CAP = MENTION_RENDER_CACHE_CAP;
window.mentionRenderCaches = { detect: mentionDetectCache, escape: mentionEscapeCache, render: mentionRenderCache };
window.mentionRenderComputes = mentionRenderComputes;
