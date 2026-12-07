/**
 * Private note section for the user profile modal.
 *
 * Lets the signed-in user attach a private note to another user's
 * profile ("remind me why this person is blocked / trusted / annoying").
 * The note is owner-scoped on the server (`GET/PUT/DELETE
 * /users/{user_id}/note`): the author is always the token's user, so a
 * note is visible only to the person who wrote it -- never to its target
 * and never in any profile/member payload. This module only renders the
 * section and talks to those endpoints; the section is hidden entirely
 * for the signed-in user's own profile.
 *
 * Failure contract: the last server-confirmed note is kept in
 * `savedNote` and is what the section displays. A failed load, save, or
 * delete leaves that prior saved note displayed (and restores the editor
 * to it) instead of blanking or half-applying the change. No reload is
 * needed for any operation: the section re-renders in place.
 */

/** Mirrors the server cap (`MAX_PRIVATE_USER_NOTE_LENGTH`, 10,000 chars). */
export const MAX_PRIVATE_NOTE_LENGTH = 10000;

const EMPTY_NOTE_TEXT = 'No note yet. Only you can see notes you write here.';
const SECTION_ID = 'profile-private-note-section';

// Monotonic setup token: the modal element is reused across opens, so a
// slow load/save for a previously viewed user must never paint over the
// section of the user now on screen.
let _setupToken = 0;

function currentUserId() {
    try {
        const state = globalThis.AppState || globalThis.window?.AppState;
        const id = state?.currentUser?.id;
        return id === null || id === undefined || id === '' ? null : String(id);
    } catch {
        return null;
    }
}

function showToast(message, kind) {
    try {
        const toast = globalThis.showToast || globalThis.window?.showToast;
        if (typeof toast === 'function') toast(message, kind);
    } catch {
        // A toast must never break the note flow itself.
    }
}

function privateNoteApi() {
    return globalThis.PlexiAPI || globalThis.window?.PlexiAPI || null;
}

function errorMessage(result, fallback) {
    const message = result?.error?.message;
    return typeof message === 'string' && message ? message : fallback;
}

/**
 * Render and wire the private-note section for `userId`'s profile modal.
 * No-ops when the modal has no section container (older/host pages), and
 * hides + clears the section when the profile is the signed-in user's.
 * Never throws and never blocks the profile itself.
 *
 * @param {string|number} userId - Profile being viewed
 * @param {HTMLElement|null} [container] - Section container (defaults to
 *   `#profile-private-note-section`)
 */
export async function initProfilePrivateNote(userId, container) {
    const section = container ?? document.getElementById(SECTION_ID);
    const token = ++_setupToken;
    if (!section) return;

    const targetId = userId === null || userId === undefined ? '' : String(userId);
    section.dataset.targetUserId = targetId;

    const hideSection = () => {
        section.innerHTML = '';
        section.hidden = true;
        section.classList.add('hidden');
    };

    // Own profile: no note (the server also rejects self-notes).
    if (!targetId || targetId === currentUserId()) {
        hideSection();
        return;
    }

    section.hidden = false;
    section.classList.remove('hidden');

    // Static shell only -- note text is always assigned via textContent /
    // textarea value below, never interpolated into HTML.
    section.innerHTML = `
        <h3 class="profile-private-note-title" id="profile-private-note-heading">Private note</h3>
        <p class="profile-private-note-hint" id="profile-private-note-hint">Only you can see this note.</p>
        <p class="profile-private-note-saved is-empty" data-private-note-saved></p>
        <label class="profile-private-note-label" for="profile-private-note-input">
            <span class="sr-only">Edit your private note about this user</span>
            <textarea
                id="profile-private-note-input"
                class="form-input profile-private-note-input"
                data-private-note-input
                rows="3"
                maxlength="${MAX_PRIVATE_NOTE_LENGTH}"
                placeholder="Write a private note about this user…"
                aria-labelledby="profile-private-note-heading"
                aria-describedby="profile-private-note-hint"
            ></textarea>
        </label>
        <div class="profile-private-note-actions">
            <button type="button" class="btn btn-primary btn-sm" data-private-note-save>Save note</button>
            <button type="button" class="btn btn-danger btn-sm" data-private-note-delete>Delete note</button>
        </div>
        <p class="profile-private-note-status" data-private-note-status role="status" aria-live="polite"></p>
    `;

    const savedEl = section.querySelector('[data-private-note-saved]');
    const textarea = section.querySelector('[data-private-note-input]');
    const saveBtn = section.querySelector('[data-private-note-save]');
    const deleteBtn = section.querySelector('[data-private-note-delete]');
    const statusEl = section.querySelector('[data-private-note-status]');
    if (!savedEl || !textarea || !saveBtn || !deleteBtn || !statusEl) {
        hideSection();
        return;
    }

    // Last server-confirmed note text; '' means "no note saved".
    let savedNote = '';

    const isStale = () => token !== _setupToken;

    const renderSaved = () => {
        savedEl.textContent = savedNote || EMPTY_NOTE_TEXT;
        savedEl.classList.toggle('is-empty', !savedNote);
        deleteBtn.disabled = !savedNote;
    };

    const setStatus = (message) => {
        statusEl.textContent = message;
    };

    const setBusy = (busy) => {
        saveBtn.disabled = busy;
        deleteBtn.disabled = busy || !savedNote;
    };

    renderSaved();

    saveBtn.addEventListener('click', async () => {
        if (isStale()) return;
        const draft = textarea.value;
        if (!draft.trim()) {
            setStatus('Write a note before saving.');
            return;
        }
        setBusy(true);
        setStatus('');
        try {
            const api = privateNoteApi();
            if (typeof api?.savePrivateNoteAboutUser !== 'function') {
                throw new Error('Private notes are unavailable');
            }
            const result = await api.savePrivateNoteAboutUser(targetId, draft);
            if (isStale()) return;
            if (result?.error) {
                throw new Error(errorMessage(result, 'Could not save your private note.'));
            }
            savedNote = typeof result?.note === 'string' ? result.note : draft;
            textarea.value = savedNote;
            renderSaved();
            setStatus('Note saved.');
            showToast('Private note saved', 'success');
        } catch (err) {
            if (isStale()) return;
            // Leave the prior saved note displayed and restore the editor
            // to it: a failed save must not masquerade as the saved text.
            renderSaved();
            textarea.value = savedNote;
            const message = err instanceof Error && err.message
                ? err.message
                : 'Could not save your private note. Your previous note is unchanged.';
            setStatus(message);
            showToast(message, 'error');
        } finally {
            if (!isStale()) setBusy(false);
        }
    });

    deleteBtn.addEventListener('click', async () => {
        if (isStale()) return;
        if (!savedNote) return;
        setBusy(true);
        setStatus('');
        try {
            const api = privateNoteApi();
            if (typeof api?.deletePrivateNoteAboutUser !== 'function') {
                throw new Error('Private notes are unavailable');
            }
            const result = await api.deletePrivateNoteAboutUser(targetId);
            if (isStale()) return;
            if (result?.error) {
                throw new Error(errorMessage(result, 'Could not delete your private note.'));
            }
            savedNote = '';
            textarea.value = '';
            renderSaved();
            setStatus('Note deleted.');
            showToast('Private note deleted', 'success');
        } catch (err) {
            if (isStale()) return;
            // Prior saved note stays displayed on a failed delete.
            renderSaved();
            const message = err instanceof Error && err.message
                ? err.message
                : 'Could not delete your private note.';
            setStatus(message);
            showToast(message, 'error');
        } finally {
            if (!isStale()) setBusy(false);
        }
    });

    // Initial load. A failure keeps the empty state (nothing was ever
    // confirmed saved) and says so in place; the profile itself already
    // rendered and must not fail because of the note.
    try {
        const api = privateNoteApi();
        if (typeof api?.getPrivateNoteAboutUser !== 'function') {
            throw new Error('Private notes are unavailable');
        }
        const result = await api.getPrivateNoteAboutUser(targetId);
        if (isStale()) return;
        if (result?.error) {
            throw new Error(errorMessage(result, 'Could not load your private note.'));
        }
        savedNote = typeof result?.note === 'string' ? result.note : '';
        textarea.value = savedNote;
        renderSaved();
    } catch (err) {
        if (isStale()) return;
        renderSaved();
        const message = err instanceof Error && err.message
            ? err.message
            : 'Could not load your private note.';
        setStatus(message);
    }
}
