/**
 * Note rendering and event handlers
 */

/**
 * Create HTML for a note
 * @param {import('../types.js').PersonalNote} note - Note object
 * @returns {string} HTML string
 */
export function createNoteHTML(note) {
    const edited = note.edited_at ? '<span class="message-edited">(edited)</span>' : '';

    return `
        <div class="message" data-message-id="${window.escapeAttribute(note.id)}">
            <div class="message-avatar" style="background: ${getAvatarColor(AppState.currentUser?.id || 0)}">
                <span class="presence-dot online"></span>
            </div>
            <div class="message-content">
                <div class="message-header">
                    <span class="message-author">${window.escapeHtml(AppState.currentUser?.username || 'You')}</span>
                    <span class="message-timestamp">${formatTimestamp(note.created_at)}</span>
                </div>
                <div class="message-text">${window.escapeHtml(note.content || '')}${edited}</div>
            </div>
            <div class="message-actions">
                <button class="icon-btn edit-btn" title="Edit" aria-label="Edit note"><i class="ph ph-pencil-simple"></i></button>
                <button class="icon-btn delete-btn" title="Delete" aria-label="Delete note"><i class="ph ph-trash"></i></button>
            </div>
        </div>
    `;
}

/**
 * Setup event handlers for a note element
 * @param {HTMLElement} element - Note element
 * @param {import('../types.js').PersonalNote} note - Note object
 */
export function setupNoteEventHandlers(element, note) {
    const editBtn = element.querySelector('.edit-btn');
    const deleteBtn = element.querySelector('.delete-btn');

    editBtn?.addEventListener('click', () => startEditNote(note));
    deleteBtn?.addEventListener('click', () => deleteNote(note.id));
}

/**
 * Start editing a note
 * @param {import('../types.js').PersonalNote} note - Note to edit
 */
export function startEditNote(note) {
    AppState.editingMessage = { ...note, isNote: true };
    const input = document.getElementById('message-input');
    if (input) {
        input.value = note.content || '';
        input.focus();
        input.dataset.editId = note.id;
    }
}

/**
 * Delete a note
 * @param {string} noteId - Note ID to delete
 */
export function deleteNote(noteId) {
    if (!confirm('Delete this note?')) return;

    const notes = getPersonalNotes().filter(n => n.id !== noteId);
    savePersonalNotes(notes);

    document.querySelector(`[data-message-id="${escapeCssSelector(noteId)}"]`)?.remove();

    if (notes.length === 0) {
        const list = document.getElementById('messages-list');
        if (list) list.innerHTML = '<div class="no-messages">No personal notes yet. Start writing!</div>';
    }

    window.showToast('Note deleted', 'success');
}

// Import dependencies (external modules are exposed as window globals)
import { getPersonalNotes, savePersonalNotes } from './index.js';