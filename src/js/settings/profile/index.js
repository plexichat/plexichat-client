/**
 * Settings Module - Profile Index
 * @module settings/profile
 */

import { currentUser } from '../state.js';
import { PlexiAPI } from '../../api.js';
import { refreshAvatarCache } from '../../ui.js';
import { escapeAttribute } from '../../ui/sanitize.js';
import { openModal, closeModal } from '../../ui/modal.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';

/**
 * Accessible name for the icon-only dismiss button of the avatar preview
 * modal. The `ph-x` glyph carries no text, so without a name assistive tech
 * announces a bare "button". This helper is pure -- derived only from a
 * constant, with no module-level mutable state -- so the label cannot leak
 * across account switches. The caller escapes it with `escapeAttribute`.
 * @returns {string}
 */
function avatarEditorCloseLabel() {
    return 'Close avatar editor';
}

/**
 * Sets up the avatar functionality
 * @function
 * @export
 * @name setupAvatar
 */
export function setupAvatar() {
    const avatarBtn = document.getElementById('change-avatar-btn');
    const avatarInput = document.getElementById('avatar-input');

    avatarBtn?.addEventListener('click', () => avatarInput?.click());

    avatarInput?.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        // A fresh pick clears any stale invalid state left by a rejected file.
        clearFieldError('avatar-input', 'avatar-input-error');
        // An upload rejection leaves the same picker linked to #avatar-error;
        // a new file must clear that state too, per the shared contract.
        clearFieldError('avatar-input', 'avatar-error');

        if (file.size > 5 * 1024 * 1024) {
            const message = 'Avatar must be less than 5MB';
            flagFieldError('avatar-input', 'avatar-input-error', message);
            // The picker input is visually hidden: focus the visible button
            // that proxies it so keyboard users land on the failing field.
            avatarBtn?.focus();
            window.showToast(message, 'error');
            return;
        }

        if (!file.type.startsWith('image/')) {
            const message = 'Please select an image file';
            flagFieldError('avatar-input', 'avatar-input-error', message);
            avatarBtn?.focus();
            window.showToast(message, 'error');
            return;
        }

        showAvatarPreviewModal(file);
    });
}

/**
 * Shows the avatar preview modal
 * @param {File} file - The selected image file
 * @function
 * @export
 * @name showAvatarPreviewModal
 */
export function showAvatarPreviewModal(file) {
    let modal = document.getElementById('avatar-preview-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'avatar-preview-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content">
                <div class="modal-header modal-header-has-close">
                    <h2>Edit Avatar</h2>
                    <button class="close-btn" data-close aria-label="${escapeAttribute(avatarEditorCloseLabel())}" title="${escapeAttribute(avatarEditorCloseLabel())}"><i class="ph ph-x"></i></button>
                </div>
                <div class="avatar-editor">
                    <div class="avatar-preview-area">
                        <div class="avatar-crop-container" id="avatar-crop-container">
                            <img id="avatar-preview-img" src="" alt="Preview" draggable="false">
                            <div class="avatar-crop-circle"></div>
                        </div>
                    </div>
                    <div class="avatar-controls">
                        <div class="avatar-zoom-control">
                            <label for="avatar-zoom">Zoom</label>
                            <input type="range" id="avatar-zoom" aria-label="Avatar zoom" aria-describedby="avatar-position-hint" min="1" max="3" step="0.1" value="1">
                        </div>
                        <div class="avatar-position-controls">
                            <button type="button" class="avatar-position-btn" data-dir="up" title="Move up" aria-label="Move up"><i class="ph ph-arrow-up"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="left" title="Move left" aria-label="Move left"><i class="ph ph-arrow-left"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="right" title="Move right" aria-label="Move right"><i class="ph ph-arrow-right"></i></button>
                            <button type="button" class="avatar-position-btn" data-dir="down" title="Move down" aria-label="Move down"><i class="ph ph-arrow-down"></i></button>
                        </div>
                        <p class="avatar-position-hint" id="avatar-position-hint">
                            Drag the image or use arrows to position
                        </p>
                    </div>
                    <div class="avatar-result-preview">
                        <span>Preview:</span>
                        <div class="avatar-result-circle" id="avatar-result-preview"></div>
                    </div>
                </div>
                <div class="error-message" id="avatar-error" role="alert" aria-live="assertive"></div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                    <button type="button" class="btn btn-primary" id="upload-avatar-btn">Upload Avatar</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Route dismissal through the shared modal stack so the opener gets
        // focus back instead of falling to <body>.
        modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('avatar-preview-modal'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => closeModal('avatar-preview-modal'));
        });
    }

    const img = modal.querySelector('#avatar-preview-img');
    const container = modal.querySelector('#avatar-crop-container');
    const zoomSlider = modal.querySelector('#avatar-zoom');
    const resultPreview = modal.querySelector('#avatar-result-preview');
    const uploadBtn = modal.querySelector('#upload-avatar-btn');
    const error = modal.querySelector('#avatar-error');

    let posX = 50, posY = 50;
    let scale = 1;
    let isDragging = false;
    let startX, startY;

    function updatePreview() {
        img.style.transform = `scale(${scale})`;
        img.style.transformOrigin = `${posX}% ${posY}%`;
        resultPreview.style.backgroundSize = `${scale * 100}%`;
        resultPreview.style.backgroundPosition = `${posX}% ${posY}%`;
    }

    // Drag fires mousemove/touchmove far faster than paint; each event used to
    // write four inline styles. Coalesce those DOM writes into one animation
    // frame per burst while keeping the position math per-event so the final
    // frame always paints the latest values.
    let previewFrame = 0;
    const requestPreview = () => {
        if (previewFrame) return;
        previewFrame = requestAnimationFrame(() => {
            previewFrame = 0;
            updatePreview();
        });
    };
    const endDrag = () => {
        isDragging = false;
        if (previewFrame) {
            cancelAnimationFrame(previewFrame);
            previewFrame = 0;
            updatePreview();
        }
    };

    const reader = new FileReader();
    reader.onload = (e) => {
        img.src = e.target.result;
        resultPreview.style.backgroundImage = `url(${e.target.result})`;
        posX = 50;
        posY = 50;
        scale = 1;
        updatePreview();
    };
    reader.readAsDataURL(file);

    zoomSlider.value = 1;
    zoomSlider.oninput = () => {
        scale = parseFloat(zoomSlider.value);
        updatePreview();
    };

    modal.querySelectorAll('.avatar-position-btn').forEach(btn => {
        btn.onclick = () => {
            const dir = btn.dataset.dir;
            const step = 5;
            switch (dir) {
                case 'up': posY = Math.max(0, posY - step); break;
                case 'down': posY = Math.min(100, posY + step); break;
                case 'left': posX = Math.max(0, posX - step); break;
                case 'right': posX = Math.min(100, posX + step); break;
            }
            updatePreview();
        };
    });

    container.onmousedown = (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        container.style.cursor = 'grabbing';
    };

    document.onmousemove = (e) => {
        if (!isDragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        posX = Math.max(0, Math.min(100, posX - dx * 0.5));
        posY = Math.max(0, Math.min(100, posY - dy * 0.5));
        startX = e.clientX;
        startY = e.clientY;
        requestPreview();
    };

    document.onmouseup = () => {
        endDrag();
        container.style.cursor = 'move';
    };

    container.ontouchstart = (e) => {
        isDragging = true;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
    };

    container.ontouchmove = (e) => {
        if (!isDragging) return;
        e.preventDefault();
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        posX = Math.max(0, Math.min(100, posX - dx * 0.5));
        posY = Math.max(0, Math.min(100, posY - dy * 0.5));
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        requestPreview();
    };

    container.ontouchend = () => {
        endDrag();
    };

    uploadBtn.onclick = async () => {
        uploadBtn.disabled = true;
        uploadBtn.dataset.originalText = 'Upload Avatar';
        uploadBtn.innerHTML = window.renderSpinner('sm') + ' Uploading...';
        // A disabled button with a spinner label is silent to assistive tech.
        // Sibling profile submit handlers already expose aria-busy; do the same
        // on the control and its #avatar-preview-modal dialog region.
        uploadBtn.setAttribute('aria-busy', 'true');
        modal?.setAttribute?.('aria-busy', 'true');
        clearFieldError('avatar-input', 'avatar-error');
        error.textContent = '';

        try {
            const result = await PlexiAPI.uploadAvatar(file);
            if (result.error) {
                error.textContent = result.error.message || 'Failed to upload avatar';
                // Mirror the accepted picker-validation contract: flag the
                // offending picker, link + announce the visible reason and
                // hand focus to the visible proxy of the hidden file input.
                flagFieldError('avatar-input', 'avatar-error', error.textContent);
                document.getElementById('change-avatar-btn')?.focus();
                uploadBtn.removeAttribute('aria-busy');
                modal?.removeAttribute?.('aria-busy');
                return;
            }

            clearFieldError('avatar-input', 'avatar-error');
            PlexiAPI.invalidateCache('/users/@me');

            if (typeof refreshAvatarCache === 'function') {
                refreshAvatarCache();
            }

            window.showToast('Avatar updated!', 'success');
            closeModal('avatar-preview-modal');

            if (result.avatar_url) {
                currentUser.avatar_url = result.avatar_url;
                if (typeof AppState !== 'undefined' && AppState.currentUser) {
                    AppState.currentUser.avatar_url = result.avatar_url;
                }
                updateAccountDisplay();
                if (typeof updateUserPanel === 'function') {
                    updateUserPanel();
                }
            } else {
                await loadUser();
            }
        } catch (err) {
            error.textContent = 'Failed to upload avatar. Please try again.';
            // request() throws on a transport failure (it only resolves to
            // {error} for HTTP responses). Keep the announced fallback copy
            // above, but append the underlying reason so the assertive
            // #avatar-error live region tells the user why the upload failed.
            const reason = typeof err?.message === 'string' ? err.message.trim() : '';
            if (reason) error.textContent += ` Reason: ${reason}`;
            flagFieldError('avatar-input', 'avatar-error', error.textContent);
            document.getElementById('change-avatar-btn')?.focus();
            uploadBtn.removeAttribute('aria-busy');
            modal?.removeAttribute?.('aria-busy');
        } finally {
            uploadBtn.disabled = false;
            uploadBtn.removeAttribute('aria-busy');
            modal?.removeAttribute?.('aria-busy');
            uploadBtn.textContent = 'Upload Avatar';
        }
    };

    // A modal dialog must expose dialog semantics and land focus inside.
    // openModal also traps Tab and restores opener focus on close.
    openModal('avatar-preview-modal');
}

/**
 * Updates the account display with current user data
 * @function
 * @export
 * @name updateAccountDisplay
 */
export function updateAccountDisplay() {
    if (!currentUser) return;

    const usernameEl = document.getElementById('account-username');
    const emailEl = document.getElementById('account-email');
    const idEl = document.getElementById('account-id');

    if (usernameEl) usernameEl.textContent = currentUser.username || 'Unknown';
    if (emailEl) emailEl.textContent = currentUser.email || 'Not set';
    if (idEl) idEl.textContent = currentUser.id || 'Unknown';

    const avatar = document.getElementById('account-avatar');
    if (avatar) {
        if (typeof renderAvatar === 'function') {
            window.renderAvatar(avatar, currentUser);
        } else {
            const color = typeof getAvatarColor === 'function'
                ? getAvatarColor(currentUser.id)
                : '#4ade80';
            avatar.style.background = color;
            avatar.style.backgroundImage = 'none';
        }
    }
}

// Re-export currentUser from state
export { currentUser } from '../state.js';