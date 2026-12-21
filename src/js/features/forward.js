
import { escapeHtml } from '../ui/sanitize.js';
import { buildForwardTargetOptions } from './forward-options.js';
import { openModal, closeModal } from '../ui/modal.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';

// Server-controlled author names, message bodies and channel/recipient names
// land in the innerHTML templates below. Use the statically imported escaper,
// never the mutable `window.escapeHtml` bridge: a clobbered bridge (DOM
// clobbering or another page script) can be an identity function, which turns
// every one of those templates into a stored-XSS sink.

export async function showForwardModal(message) {
    let modal = document.getElementById('forward-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'forward-modal';
        modal.className = 'modal';

        // The dialog is routed through the shared openModal/closeModal stack,
        // which captures/restores the opener and owns Escape and Tab
        // containment. `_focusFirst` stays as a small local helper so focus
        // lands on a real control (not the modal wrapper) on every open,
        // including repeat opens after an account switch.
        const FOCUSABLE_SELECTOR = [
            'a[href]',
            'button:not([disabled])',
            'input:not([disabled]):not([type="hidden"])',
            'select:not([disabled])',
            'textarea:not([disabled])',
            '[tabindex]:not([tabindex="-1"])',
        ].join(', ');
        modal._focusFirst = () => {
            const target = Array.from(modal.querySelectorAll(FOCUSABLE_SELECTOR)).find(
                (el) => !el.disabled
                    && el.getAttribute('aria-hidden') !== 'true'
                    && !el.closest('[hidden]')
                    && !el.closest('[aria-hidden="true"]'),
            ) || modal;
            if (typeof target.focus === 'function') target.focus();
        };
        const close = () => closeModal('forward-modal');
        modal._close = close;

        // Escape is the standard dismissal key for a role="dialog". Once
        // setupModalCloseHandlers() has run (the normal app path), the central
        // listener owns Escape for the topmost stacked dialog, so defer to it.
        // This local listener remains active only for hosts/tests that open the
        // dialog without the central handlers, keeping Escape dismissal there.
        document.addEventListener('keydown', (e) => {
            if (document.documentElement.dataset.modalCloseHandlersBound === 'true') return;
            if (e.key !== 'Escape') return;
            if (modal.classList.contains('hidden')) return;
            e.preventDefault();
            close();
        });

        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body" role="dialog" aria-modal="true" aria-labelledby="forward-modal-title">
                <div class="modal-header modal-header-has-close">
                    <h2 id="forward-modal-title"><i class="ph ph-arrow-bend-up-right"></i> Forward Message</h2>
                    <button class="icon-btn" data-close aria-label="Close">&times;</button>
                </div>
                <div class="modal-body">
                    <div class="feature-forward-preview" id="forward-preview"></div>
                    <div class="form-group">
                        <label for="forward-target">Select Target Conversation</label>
                        <select id="forward-target" class="form-input" aria-label="Forward to">
                            <option value="">Loading channels...</option>
                        </select>
                    </div>
                    <div id="forward-error" class="error-message" role="alert" aria-live="assertive"></div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close aria-label="Close">Cancel</button>
                    <button class="btn btn-primary" id="confirm-forward-btn">Forward</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        modal.querySelector('.modal-overlay').addEventListener('click', close);
        modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    }

    // The dialog is retained across opens. A previous attempt may have left its
    // failure in the assertive #forward-error region and kept the target select
    // flagged with aria-invalid/aria-describedby; tabbing to that select would
    // re-read the stale error. Clear the message, the flag and the link before
    // the new open.
    clearFieldError('forward-target', 'forward-error');

    const preview = modal.querySelector('#forward-preview');
    preview.innerHTML = `
        <div class="feature-forward-msg" tabindex="0" role="region" aria-label="Forwarded message preview">
            <strong>${escapeHtml(message.author_username || 'Unknown')}</strong>
            <p>${escapeHtml((message.content || '').substring(0, 200))}</p>
        </div>
    `;

    const select = modal.querySelector('#forward-target');
    // The target list is derived from server-controlled data and was rebuilt
    // (and re-escaped) on every open. `buildForwardTargetOptions` keeps that
    // exact escaping but memoizes the derived markup in a bounded LRU cache.
    let dmChannels = [];
    try {
        const dmResult = await PlexiAPI.getDMChannels();
        if (!dmResult.error && Array.isArray(dmResult)) dmChannels = dmResult;
    } catch {}

    select.innerHTML = buildForwardTargetOptions(
        dmChannels,
        AppState.servers,
        AppState.channels,
    );

    const forwardBtn = modal.querySelector('#confirm-forward-btn');
    // The forward is an async write. Without this guard an impatient double-click
    // (or a slow network) forwards the same message twice and the button gives no
    // acknowledgement until the request settles. Keep the guard local to this
    // modal open so switching accounts (which reopens the modal) starts clean.
    let forwarding = false;
    forwardBtn.onclick = async () => {
        if (forwarding) return;
        const targetId = select.value;
        if (!targetId) {
            // Validation failures must identify the offending control, not
            // just raise a toast: flag it aria-invalid, link + announce the
            // inline message via aria-describedby, and move focus there.
            flagFieldError('forward-target', 'forward-error', 'Select a target conversation before forwarding.');
            window.showToast('Select a target', 'error');
            return;
        }

        forwarding = true;
        forwardBtn.disabled = true;
        forwardBtn.setAttribute('aria-busy', 'true');
        try {
            const result = await PlexiAPI.forwardMessage(message.id, targetId);
            if (result.error) {
                // Write the refused reason straight into the assertive live
                // region so the async failure is announced (WCAG 4.1.3), then
                // flag + focus the offending target control.
                modal.querySelector('#forward-error').textContent = result.error.message;
                flagFieldError('forward-target', 'forward-error', result.error.message);
            } else {
                window.showToast('Message forwarded!', 'success');
                modal._close();
            }
        } finally {
            // Always release, including on a refused or thrown request, so a
            // later click still works.
            forwarding = false;
            forwardBtn.disabled = false;
            forwardBtn.removeAttribute('aria-busy');
        }
    };

    openModal('forward-modal');
    modal._focusFirst();
}