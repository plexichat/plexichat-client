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
    AppState.currentChannel = {
        id: localNotesId,
        channel_type: 'notes',
        name: 'Personal Notes'
    };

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

    list.querySelectorAll('.message').forEach(el => {
        const noteId = el.dataset.messageId;
        const note = notes.find(n => n.id === noteId);
        if (note) setupNoteEventHandlers(el, note);
    });

    list.scrollTop = list.scrollHeight;
}

// Personal notes cache
let _personalNotesCache = null;
let _personalNotesLoaded = false;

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
    return _personalNotesLoaded;
}

/**
 * Mark personal notes as loaded from cloud
 * @param {boolean} v - Loaded state
 */
export function setPersonalNotesLoaded(v) {
    _personalNotesLoaded = v;
}

/**
 * Get personal notes - loads from cloud first, falls back to local
 * @returns {import('../types.js').PersonalNote[]}
 */
export function getPersonalNotes() {
    if (_personalNotesCache !== null) {
        return _personalNotesCache;
    }
    try {
        const stored = localStorage.getItem('plexichat_personal_notes');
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
    const safeNotes = normalizePersonalNotes(notes);
    _personalNotesCache = safeNotes;
    try {
        localStorage.setItem('plexichat_personal_notes', JSON.stringify(safeNotes));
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