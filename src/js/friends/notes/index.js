/**
 * Personal notes main functions
 */

export * from './cloud.js';
export * from './render.js';

// External modules (state, api, channels, ui) are exposed as window globals.
import { loadPersonalNotesFromCloud } from './cloud.js';
import { createNoteHTML, setupNoteEventHandlers } from './render.js';

/**
 * Open personal notes view
 * @returns {Promise<void>}
 */
export async function openPersonalNotes() {
    AppState.currentServer = null;

    // Cloud sync for notes is enabled on the backend.
    const cloudSyncEnabled = true;

    if (cloudSyncEnabled) {
        // Try to get notes channel from server
        try {
            const result = await PlexiAPI.request('GET', '/users/@me/notes');
            if (result && result.id && !result.error) {
                // Use selectChannel for consistent UI and state
                await window.selectChannel(result.id);
                return;
            }
        } catch (e) {
            console.warn('Failed to get notes channel from server, falling back to local:', e);
        }
    }

    // Fallback to local storage if server doesn't support notes
    const localNotesId = 'personal-notes';
    const previousChannelId = AppState.currentChannel?.id;
    AppState.currentChannel = {
        id: localNotesId,
        channel_type: 'notes',
        name: 'Personal Notes'
    };
    // This fallback assigns the channel directly instead of going through
    // selectChannel, so dismiss any suggestion popup left open in the
    // outgoing channel here; hide() also cancels its pending mention
    // debounce / blur dismissal timers. Each hide is isolated, matching
    // the gated picker/menu dismissals below: a throwing suggestion popup
    // must not abort the open after currentChannel was reassigned, which
    // would leave the slash popup, the pickers, the context menu and the
    // thread panels open over a view never repainted for Personal Notes.
    try { window.MentionAutocomplete?.hide?.(); } catch { /* mention popup unavailable */ }
    try { window.SlashCommands?.hide?.(); } catch { /* slash popup unavailable */ }
    // Same bypass: the per-channel thread drawer/pane live outside the
    // repainted messages container and would float over Personal Notes
    // still bound to the outgoing channel's thread. Close them on a real
    // switch only, mirroring selectChannel's same-channel reselect.
    // The body-level emoji/sticker pickers and context menu are the same
    // shape beyond the thread panels: they live outside the composer
    // container, a picker callback still writes into the shared textarea
    // just repainted for Personal Notes, and context-menu handlers still
    // act on the outgoing channel's messages. selectChannel dismisses all
    // of them on a real switch (each hide isolated, and a picker's hide()
    // also cancels its pending lazy-chunk show); do the same here.
    if (String(previousChannelId ?? '') !== localNotesId) {
        try { window.EmojiPicker?.hide?.(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide?.(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide?.(); } catch { /* context menu unavailable */ }
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
    }

    document.getElementById('content-title').textContent = 'Personal Notes';
    document.getElementById('welcome-screen')?.classList.add('hidden');
    document.getElementById('messages-list')?.classList.remove('hidden');
    document.getElementById('message-input-container')?.classList.remove('hidden');
    document.getElementById('members-sidebar')?.classList.add('hidden');

    // Track as last channel for restoration. Blocked storage must not abort
    // the open, which has already switched the view to the notes channel.
    try {
        localStorage.setItem('plexichat-last-channel-id', localNotesId);
    } catch {
        // Session-only channel selection; nothing else depends on the write.
    }

    await loadPersonalNotes();
}

/**
 * Load personal notes
 * @returns {Promise<void>}
 */
export async function loadPersonalNotes() {
    const list = document.getElementById('messages-list');
    if (!list) return;

    // Try to load from cloud first (will merge with local)
    await loadPersonalNotesFromCloud();

    // Get notes (now potentially merged from cloud)
    const notes = getPersonalNotes();

    if (notes.length === 0) {
        list.innerHTML = '<div class="no-messages">No personal notes yet. Start writing!</div>';
        return;
    }

    list.innerHTML = notes.map(note => createNoteHTML(note)).join('');

    // Index the snapshot once instead of running a linear notes.find() for
    // every rendered element. With up to MAX_PERSONAL_NOTES notes the old
    // per-element scan was O(n^2) on every open; this makes wiring O(n).
    // First-wins preserves the old find() semantics for duplicate ids. The
    // map is built from the exact `notes` snapshot used for the HTML above,
    // so it can never surface stale or another account's data.
    const notesById = new Map();
    for (const note of notes) {
        if (note && typeof note.id === 'string' && !notesById.has(note.id)) {
            notesById.set(note.id, note);
        }
    }
    list.querySelectorAll('.message').forEach(el => {
        const note = notesById.get(el.dataset.messageId);
        if (note) setupNoteEventHandlers(el, note);
    });

    list.scrollTop = list.scrollHeight;
}

// Personal notes cache
let _personalNotesCache = null;
let _personalNotesLoaded = false;
/**
 * Identity whose notes the two module-level variables above belong to. They
 * are private module state that survives an in-tab account switch, so without
 * this guard a second account inherits the previous account's cached notes and
 * (via isPersonalNotesLoaded) skips re-reading its own cloud setting.
 */
let _notesOwner = undefined;

// Notes were historically stored under a single global key, so a second
// account signing in on the same browser read (and overwrote) the first
// account's notes. New writes are namespaced per account; the legacy key is
// migrated into the current account once so existing notes are not lost.
export const PERSONAL_NOTES_KEY = 'plexichat_personal_notes';
const PERSONAL_NOTES_KEY_PREFIX = 'plexichat_personal_notes:';
const ANONYMOUS_NOTES_OWNER = 'anonymous';

function notesOwnerId() {
  try {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const id = state && state.currentUser ? state.currentUser.id : null;
    return id === null || id === undefined || id === '' ? ANONYMOUS_NOTES_OWNER : String(id);
  } catch {
    return ANONYMOUS_NOTES_OWNER;
  }
}

/**
 * Per-account storage key. The owner is URI-encoded so a crafted id containing
 * separators cannot produce an ambiguous key colliding with another account's
 * namespace.
 */
export function personalNotesStorageKey(owner) {
  return `${PERSONAL_NOTES_KEY_PREFIX}${encodeURIComponent(String(owner || ANONYMOUS_NOTES_OWNER))}`;
}

/** Reset the cached notes/loaded flag when the signed-in account changes. */
function syncNotesOwner() {
  const owner = notesOwnerId();
  if (_notesOwner !== owner) {
    _notesOwner = owner;
    _personalNotesCache = null;
    _personalNotesLoaded = false;
  }
  return owner;
}

/**
 * Notes are restored from localStorage and from a JSON-valued cloud setting,
 * so the parsed shape is not trusted. An object, a string, or an array holding
 * `null` used to reach `notes.map()` / `notes.push()` directly and break the
 * whole notes view; an unbounded array could also grow until storage or the
 * DOM gave out. Both reads and writes go through this normalizer.
 */
export const MAX_PERSONAL_NOTES = 1000;

/**
 * Coerce untrusted stored data into a bounded array of well-formed notes.
 * @param {unknown} value
 * @returns {import('../types.js').PersonalNote[]}
 */
export function normalizePersonalNotes(value) {
    if (!Array.isArray(value)) return [];

    const timestamp = (v) => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
        return 0;
    };

    const notes = [];
    for (const note of value) {
        if (!note || typeof note !== 'object' || Array.isArray(note)) continue;
        if (typeof note.id !== 'string' || !note.id) continue;
        if (typeof note.content !== 'string') continue;
        notes.push({
            id: note.id,
            content: note.content,
            created_at: timestamp(note.created_at),
            edited_at: note.edited_at == null ? null : timestamp(note.edited_at),
        });
    }

    if (notes.length > MAX_PERSONAL_NOTES) {
        notes.sort((a, b) => a.created_at - b.created_at);
        return notes.slice(-MAX_PERSONAL_NOTES);
    }
    return notes;
}

/**
 * Whether personal notes have been loaded from cloud already
 * @returns {boolean}
 */
export function isPersonalNotesLoaded() {
    syncNotesOwner();
    return _personalNotesLoaded;
}

/**
 * Mark personal notes as loaded from cloud
 * @param {boolean} v - Loaded state
 */
export function setPersonalNotesLoaded(v) {
    syncNotesOwner();
    _personalNotesLoaded = v;
}

/**
 * Get personal notes - loads from cloud first, falls back to local.
 *
 * The persisted list is namespaced per account: switching accounts in the same
 * tab must never expose the previous account's notes, and the private cache
 * must be rebuilt for the new identity (both handled by syncNotesOwner). A
 * pre-namespacing global list is migrated into the current account once.
 * @returns {import('../types.js').PersonalNote[]}
 */
export function getPersonalNotes() {
    const owner = syncNotesOwner();
    if (_personalNotesCache !== null) {
        return _personalNotesCache;
    }
    try {
        const key = personalNotesStorageKey(owner);
        let stored = localStorage.getItem(key);
        if (stored === null && owner !== ANONYMOUS_NOTES_OWNER) {
            // Legacy global list: migrate it once into this account's key, then
            // drop the shared key so no later account can inherit these notes.
            stored = localStorage.getItem(PERSONAL_NOTES_KEY);
            if (stored !== null) {
                try { localStorage.setItem(key, stored); } catch {}
                try { localStorage.removeItem(PERSONAL_NOTES_KEY); } catch {}
            }
        }
        _personalNotesCache = normalizePersonalNotes(stored ? JSON.parse(stored) : []);
        return _personalNotesCache;
    } catch {
        _personalNotesCache = [];
        return [];
    }
}

/**
 * Save personal notes - saves to localStorage only
 * NOTE: Cloud sync disabled until proper notes channel is implemented on server
 * @param {import('../types.js').PersonalNote[]} notes - Notes to save
 */
export function savePersonalNotes(notes) {
    const owner = syncNotesOwner();
    const safeNotes = normalizePersonalNotes(notes);
    _personalNotesCache = safeNotes;
    try {
        localStorage.setItem(personalNotesStorageKey(owner), JSON.stringify(safeNotes));
    } catch (e) {
        console.error('Failed to save notes locally:', e);
    }
    if (typeof syncSettingToCloud === 'function') {
        syncSettingToCloud('personal_notes', JSON.stringify(safeNotes));
    } else if (typeof PlexiAPI !== 'undefined' && PlexiAPI?.setSetting) {
        PlexiAPI.setSetting('personal_notes', JSON.stringify(safeNotes)).catch(err => {
            console.warn('Failed to sync personal notes to cloud:', err);
        });
    }
}