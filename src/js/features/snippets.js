/**
 * Saved snippets ("quick replies").
 *
 * A private, per-user library of reusable composer text. The manager dialog
 * lists the caller's snippets and can insert one into the composer at the
 * caret, edit it, delete it, or save a new one. Message actions seed the same
 * dialog through "Save as snippet" (name derived from the message's opening
 * words). Every mutation re-reads the list in place -- no page reload.
 */

import { openModal, closeModal } from '../ui/modal.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';

const MODAL_ID = 'snippets-modal';
const MAX_NAME_LENGTH = 80;
const MAX_CONTENT_LENGTH = 4000;
const DERIVED_NAME_LENGTH = 40;
const PREVIEW_LENGTH = 140;

/** @type {Array<Object>} Last list returned by the server. */
let snippets = [];
/** @type {string|null} Snippet id being edited, or null for a new snippet. */
let editingId = null;

function toast(message, type = 'info') {
    try {
        window.showToast?.(message, type);
    } catch {
        /* toasts are best effort */
    }
}

/**
 * Derive a short snippet name from a message body.
 *
 * Uses the first non-empty line, collapses whitespace and truncates with an
 * ellipsis so the name field always starts with something recognisable.
 * @param {string} content
 * @param {number} [limit]
 * @returns {string}
 */
export function snippetNameFromContent(content, limit = DERIVED_NAME_LENGTH) {
    const firstLine = String(content ?? '')
        .split(/\r?\n/)
        .find((line) => line.trim()) || '';
    const collapsed = firstLine.replace(/\s+/g, ' ').trim();
    const max = Math.max(1, Number(limit) || DERIVED_NAME_LENGTH);
    if (!collapsed) return 'New snippet';
    if (collapsed.length <= max) return collapsed;
    return `${collapsed.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Insert text into the composer at the caret (replacing any selection).
 * @param {string} content
 * @param {Document} [doc]
 * @returns {boolean} false when the composer is not mounted
 */
export function insertSnippetIntoComposer(content, doc = document) {
    const input = doc.getElementById('message-input');
    if (!input) return false;
    const text = String(content ?? '');
    const start = Number.isFinite(input.selectionStart)
        ? input.selectionStart
        : input.value.length;
    const end = Number.isFinite(input.selectionEnd) ? input.selectionEnd : start;
    if (typeof input.setRangeText === 'function') {
        input.setRangeText(text, start, end, 'end');
    } else {
        input.value = input.value.slice(0, start) + text + input.value.slice(end);
    }
    input.focus?.();
    const view = input.ownerDocument?.defaultView;
    const EventCtor = view?.Event || (typeof Event !== 'undefined' ? Event : null);
    if (EventCtor) input.dispatchEvent(new EventCtor('input', { bubbles: true }));
    return true;
}

function previewText(content) {
    const collapsed = String(content ?? '').replace(/\s+/g, ' ').trim();
    return collapsed.length > PREVIEW_LENGTH
        ? `${collapsed.slice(0, PREVIEW_LENGTH - 1)}…`
        : collapsed;
}

function ensureModal() {
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'modal hidden';
    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content modal-large modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="snippets-modal-title">
            <div class="modal-header modal-header-has-close">
                <h2 id="snippets-modal-title"><i class="ph ph-lightning"></i> Saved snippets</h2>
                <button type="button" class="icon-btn" data-close aria-label="Close snippets">&times;</button>
            </div>
            <div class="modal-body">
                <div id="snippets-list" class="feature-list" role="region" aria-label="Saved snippets" aria-live="polite"></div>
                <form id="snippets-form" class="snippet-form" novalidate>
                    <h3 id="snippets-form-title">New snippet</h3>
                    <div class="form-group">
                        <label for="snippet-name-input">Name</label>
                        <input id="snippet-name-input" type="text" maxlength="${MAX_NAME_LENGTH}" autocomplete="off" required>
                        <small class="field-error" id="snippet-name-error"></small>
                    </div>
                    <div class="form-group">
                        <label for="snippet-content-input">Content</label>
                        <textarea id="snippet-content-input" rows="4" maxlength="${MAX_CONTENT_LENGTH}" required></textarea>
                        <small class="field-error" id="snippet-content-error"></small>
                    </div>
                    <div class="snippet-form-actions">
                        <button type="submit" class="btn btn-primary" id="snippet-save-btn">Save snippet</button>
                        <button type="button" class="btn btn-secondary" id="snippet-cancel-btn" hidden>Cancel edit</button>
                    </div>
                </form>
            </div>
        </div>`;
    document.body.appendChild(modal);
    modal.querySelector('.modal-overlay')?.addEventListener('click', () => closeModal(MODAL_ID));
    modal.querySelectorAll('[data-close]').forEach((button) => {
        button.addEventListener('click', () => closeModal(MODAL_ID));
    });
    return modal;
}

function renderList() {
    const list = document.getElementById(MODAL_ID)?.querySelector('#snippets-list');
    if (!list) return;
    list.replaceChildren();
    // Build into a detached fragment and mount once: renderList() runs
    // against the already-open manager dialog on every open/save/delete
    // refresh, so appending each row to the live list forced O(rows)
    // style/layout invalidations per refresh for rows built detached anyway.
    const fragment = document.createDocumentFragment();
    if (snippets.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'feature-empty';
        empty.textContent = 'No snippets yet. Save one from a message or with the form below.';
        fragment.appendChild(empty);
        list.appendChild(fragment);
        return;
    }
    for (const snippet of snippets) {
        const row = document.createElement('div');
        row.className = 'feature-list-item';
        row.dataset.snippetId = String(snippet.id);
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', `Snippet ${snippet.name || ''}`.trim());

        const icon = document.createElement('div');
        icon.className = 'feature-item-icon';
        icon.innerHTML = '<i class="ph ph-lightning" aria-hidden="true"></i>';

        const body = document.createElement('div');
        body.className = 'feature-item-content';
        const title = document.createElement('div');
        title.className = 'feature-item-title';
        title.textContent = snippet.name || 'Untitled snippet';
        const preview = document.createElement('div');
        preview.className = 'feature-item-preview';
        preview.textContent = previewText(snippet.content);
        body.append(title, preview);

        const actions = document.createElement('div');
        actions.className = 'snippet-item-actions';
        for (const [action, label, extraClass] of [
            ['insert', 'Insert', 'btn btn-small btn-secondary'],
            ['edit', 'Edit', 'btn btn-small btn-secondary'],
            ['delete', 'Delete', 'icon-btn snippet-delete'],
        ]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = extraClass;
            button.dataset.action = action;
            button.textContent = action === 'delete' ? '×' : label;
            if (action === 'delete') {
                button.setAttribute(
                    'aria-label',
                    `Delete snippet ${snippet.name || ''}`.trim(),
                );
                button.title = 'Delete snippet';
            }
            actions.appendChild(button);
        }

        row.append(icon, body, actions);
        fragment.appendChild(row);
    }
    list.appendChild(fragment);
}

async function refreshList() {
    const result = await PlexiAPI.listSnippets();
    if (result?.error) {
        toast(`Failed to load snippets: ${result.error.message}`, 'error');
        return false;
    }
    snippets = Array.isArray(result?.snippets) ? result.snippets : [];
    renderList();
    return true;
}

// A successful delete disables the clicked button and then rebuilds
// #snippets-list via refreshList()/renderList() (replaceChildren), which
// detaches it. Remember whether it held focus and the row slot it occupied,
// then move focus to the Delete button of the row that slides into that
// slot (scanning forward, then backward), or keep a focus stop on the list
// when no row remains -- mirroring refocusPasskeyRevoke for passkey cards.
// A delete that never held focus must not steal it.
function refocusSnippetDelete(list, hadFocus, slot) {
    if (!hadFocus || !list) return;
    const rows = list.querySelectorAll('.feature-list-item');
    const start = rows.length ? Math.min(Math.max(slot, 0), rows.length - 1) : 0;
    let nextBtn = null;
    for (let i = start; i < rows.length && !nextBtn; i += 1) {
        nextBtn = rows[i].querySelector('[data-action="delete"]');
    }
    for (let i = start - 1; i >= 0 && !nextBtn; i -= 1) {
        nextBtn = rows[i].querySelector('[data-action="delete"]');
    }
    if (nextBtn) {
        nextBtn.focus();
    } else {
        // No row left to host focus: keep a focus stop in the list so a
        // keyboard user is not dumped on <body> inside the modal.
        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
        list.focus();
    }
}

function startEdit(snippet) {
    editingId = String(snippet.id);
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    modal.querySelector('#snippet-name-input').value = snippet.name || '';
    modal.querySelector('#snippet-content-input').value = snippet.content || '';
    clearFieldError('snippet-name-input', 'snippet-name-error');
    clearFieldError('snippet-content-input', 'snippet-content-error');
    modal.querySelector('#snippets-form-title').textContent = 'Edit snippet';
    modal.querySelector('#snippet-save-btn').textContent = 'Update snippet';
    modal.querySelector('#snippet-cancel-btn').hidden = false;
    modal.querySelector('#snippet-name-input').focus();
}

function resetForm() {
    editingId = null;
    const modal = document.getElementById(MODAL_ID);
    if (!modal) return;
    modal.querySelector('#snippets-form')?.reset();
    clearFieldError('snippet-name-input', 'snippet-name-error');
    clearFieldError('snippet-content-input', 'snippet-content-error');
    modal.querySelector('#snippets-form-title').textContent = 'New snippet';
    modal.querySelector('#snippet-save-btn').textContent = 'Save snippet';
    modal.querySelector('#snippet-cancel-btn').hidden = true;
}

async function onListClick(event) {
    const button = event.target?.closest?.('[data-action]');
    if (!button) return;
    const row = button.closest('[data-snippet-id]');
    if (!row) return;
    const snippet = snippets.find(
        (item) => String(item.id) === row.dataset.snippetId,
    );
    if (!snippet) return;

    if (button.dataset.action === 'insert') {
        if (!insertSnippetIntoComposer(snippet.content)) {
            toast('Composer is not available', 'error');
            return;
        }
        closeModal(MODAL_ID);
        toast('Snippet inserted', 'success');
        return;
    }
    if (button.dataset.action === 'edit') {
        startEdit(snippet);
        return;
    }
    if (button.dataset.action === 'delete') {
        // Capture focus/slot before disabling: disabling the focused button
        // drops focus, and refreshList() below replaces the whole list.
        const list = document.getElementById('snippets-list');
        const hadFocus = document.activeElement === button;
        const slot = row && list
            ? Array.prototype.indexOf.call(
                list.querySelectorAll('.feature-list-item'),
                row,
            )
            : -1;
        button.disabled = true;
        const result = await PlexiAPI.deleteSnippet(snippet.id);
        if (result?.error) {
            button.disabled = false;
            if (hadFocus) button.focus();
            toast(`Failed to delete snippet: ${result.error.message}`, 'error');
            return;
        }
        if (editingId === String(snippet.id)) resetForm();
        toast('Snippet deleted', 'success');
        const refreshed = await refreshList();
        if (refreshed) {
            refocusSnippetDelete(
                document.getElementById('snippets-list') || list,
                hadFocus,
                slot,
            );
        } else if (hadFocus) {
            // The list was not rebuilt, so the original button is still in
            // the DOM; re-enable it and give the lost focus back.
            button.disabled = false;
            button.focus();
        }
    }
}

async function onSave() {
    const modal = document.getElementById(MODAL_ID);
    const nameInput = modal?.querySelector('#snippet-name-input');
    const contentInput = modal?.querySelector('#snippet-content-input');
    const saveButton = modal?.querySelector('#snippet-save-btn');
    if (!nameInput || !contentInput) return;

    const name = nameInput.value.trim();
    const content = contentInput.value;
    // Client-side failures go through the shared field-error helper: the
    // control is flagged aria-invalid, linked to a persistent inline reason
    // via aria-describedby, announced once and focused, then cleared by the
    // first correction. A transient toast left screen-reader users with no
    // way back to the field and no state to clear.
    if (!name) {
        flagFieldError('snippet-name-input', 'snippet-name-error', 'Give the snippet a name');
        return;
    }
    if (!content.trim()) {
        flagFieldError('snippet-content-input', 'snippet-content-error', 'Snippet content cannot be empty');
        return;
    }

    if (saveButton) saveButton.disabled = true;
    try {
        const result = editingId
            ? await PlexiAPI.updateSnippet(editingId, { name, content })
            : await PlexiAPI.createSnippet(name, content);
        if (result?.error) {
            toast(`Failed to save snippet: ${result.error.message}`, 'error');
            return;
        }
        const wasEditing = Boolean(editingId);
        resetForm();
        await refreshList();
        toast(wasEditing ? 'Snippet updated' : 'Snippet saved', 'success');
    } finally {
        if (saveButton) saveButton.disabled = false;
    }
}

function bindHandlers(modal) {
    if (modal.dataset.snippetHandlers === 'bound') return;
    modal.dataset.snippetHandlers = 'bound';
    modal.querySelector('#snippets-list')?.addEventListener('click', (event) => {
        void onListClick(event);
    });
    modal.querySelector('#snippets-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        void onSave();
    });
    modal.querySelector('#snippet-cancel-btn')?.addEventListener('click', () => {
        resetForm();
    });
}

/**
 * Open the snippet manager, optionally prefilled with a draft.
 * @param {{name?: string, content?: string}|null} [draft]
 * @returns {Promise<void>}
 */
export async function showSnippetsModal(draft = null) {
    const modal = ensureModal();
    bindHandlers(modal);
    resetForm();
    const list = modal.querySelector('#snippets-list');
    if (list) list.textContent = 'Loading snippets…';
    if (draft && typeof draft === 'object') {
        modal.querySelector('#snippet-name-input').value = draft.name || '';
        modal.querySelector('#snippet-content-input').value = draft.content || '';
    }
    openModal(MODAL_ID);
    await refreshList();
    if (draft) modal.querySelector('#snippet-name-input')?.focus();
}

/**
 * Open the manager prefilled from a message's text.
 * @param {Object} message
 * @returns {Promise<void>}
 */
export async function saveMessageAsSnippet(message) {
    const content = String(message?.content ?? '');
    if (!content.trim()) {
        toast('This message has no text to save', 'error');
        return;
    }
    await showSnippetsModal({
        name: snippetNameFromContent(content),
        content,
    });
}
