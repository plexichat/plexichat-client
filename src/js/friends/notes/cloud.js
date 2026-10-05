/**
 * Cloud sync functions for personal notes
 */

/**
 * Load personal notes from cloud (called on app init)
 * NOTE: Cloud sync disabled - server doesn't support individual settings endpoint
 * Personal notes are stored locally only until proper notes channel is implemented
 * @returns {Promise<void>}
 */
export async function loadPersonalNotesFromCloud() {
    if (isPersonalNotesLoaded()) return;
    setPersonalNotesLoaded(true);

    if (typeof PlexiAPI === 'undefined' || !PlexiAPI.getSetting) return;
    try {
        const result = await PlexiAPI.getSetting('personal_notes');
        if (!result || result.error || !result.value) return;
        let cloudNotes = [];
        try {
            cloudNotes = JSON.parse(result.value);
        } catch {
            return;
        }
        if (!Array.isArray(cloudNotes)) return;
        const localNotes = getPersonalNotes();
        const byId = new Map();
        localNotes.forEach(note => {
            if (note && note.id) byId.set(note.id, note);
        });
        cloudNotes.forEach(note => {
            if (!note || !note.id) return;
            const existing = byId.get(note.id);
            const existingTime = existing?.edited_at || existing?.created_at || 0;
            const incomingTime = note.edited_at || note.created_at || 0;
            if (!existing || incomingTime > existingTime) {
                byId.set(note.id, note);
            }
        });
        const merged = Array.from(byId.values()).sort((a, b) => (a.created_at || 0) - (b.created_at || 0));
        if (merged.length > 0) savePersonalNotes(merged);
    } catch (e) {
        console.warn('Failed to load personal notes from cloud:', e);
    }
}

/**
 * Send a personal note (local or via API)
 * @param {string} content - Note content
 * @returns {Promise<boolean|null>} true when saved, null when refused, so
 *   the composer can keep the draft instead of clearing it unconditionally.
 */
export async function sendPersonalNote(content) {
    if (!content.trim()) return null;

    // If we have a server-side notes channel, use the regular message API
    if (AppState.currentChannel?.id && AppState.currentChannel.id !== 'personal-notes') {
        const editId = document.getElementById('message-input')?.dataset.editId;

        if (editId && AppState.editingMessage) {
            // Edit existing message via API; edited_at ?? created_at of the
            // rendered message acts as the optimistic-concurrency token.
            const editing = AppState.editingMessage;
            const result = await PlexiAPI.editMessage(
                AppState.currentChannel.id,
                editId,
                content,
                editing.edited_at ?? editing.created_at ?? null,
            );
            if (result.error) {
                window.showToast('Failed to update note: ' + result.error.message, 'error');
                return null;
            }
            AppState.editingMessage = null;
            delete document.getElementById('message-input').dataset.editId;
            window.showToast('Note updated', 'success');
        } else {
            // Send new message via API
            const result = await PlexiAPI.sendMessage(AppState.currentChannel.id, content);
            if (result.error) {
                window.showToast('Failed to save note: ' + result.error.message, 'error');
                return null;
            }
            // Message will be added via handleNewMessage
            window.showToast('Note saved', 'success');
        }
        return true;
    }

    // Fallback to local storage
    const notes = getPersonalNotes();
    const editId = document.getElementById('message-input')?.dataset.editId;

    if (editId && AppState.editingMessage?.isNote) {
        // Edit existing note
        const noteIndex = notes.findIndex(n => n.id === editId);
        if (noteIndex !== -1) {
            notes[noteIndex].content = content;
            notes[noteIndex].edited_at = Date.now();
            savePersonalNotes(notes);

            const el = document.querySelector(`[data-message-id="${escapeCssSelector(editId)}"]`);
            if (el) {
                const newEl = document.createElement('div');
                newEl.innerHTML = createNoteHTML(notes[noteIndex]);
                const noteDiv = newEl.firstElementChild;
                setupNoteEventHandlers(noteDiv, notes[noteIndex]);
                el.replaceWith(noteDiv);
            }

            window.showToast('Note updated', 'success');
        }

        AppState.editingMessage = null;
        delete document.getElementById('message-input').dataset.editId;
    } else {
        // Create new note
        const note = {
            id: 'note-' + Date.now() + '-' + Math.random().toString(36).substring(2, 11),
            content: content,
            created_at: Date.now(),
            edited_at: null
        };

        notes.push(note);
        savePersonalNotes(notes);

        const list = document.getElementById('messages-list');
        if (list) {
            const noMessages = list.querySelector('.no-messages');
            if (noMessages) noMessages.remove();

            const noteEl = document.createElement('div');
            noteEl.innerHTML = createNoteHTML(note);
            const noteDiv = noteEl.firstElementChild;
            setupNoteEventHandlers(noteDiv, note);
            list.appendChild(noteDiv);
            list.scrollTop = list.scrollHeight;
        }

        window.showToast('Note saved', 'success');
    }

    return true;
}

// Import dependencies (external modules are exposed as window globals)
import { getPersonalNotes, savePersonalNotes, isPersonalNotesLoaded, setPersonalNotesLoaded } from './index.js';
import { createNoteHTML, setupNoteEventHandlers } from './render.js';