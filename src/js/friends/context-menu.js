/**
 * Context Menu Module
 *
 * Friend context menu and user reporting.
 */

import { openDM } from './actions/dm.js';
import { removeFriend } from './actions/friendship.js';
import { blockUser } from './actions/blocking.js';
import { showUserProfile } from './profile/index.js';
import { openModal, closeModal } from '../ui/modal.js';
import { flagFieldError, clearFieldError } from '../app/form-field-errors.js';

/**
 * Show context menu for a friend/relationship item
 * @param {Event} e - Context menu event
 * @param {Object} rel - Relationship object
 */
export function showFriendContextMenu(e, rel) {
    e.preventDefault();

    const items = [
        { label: 'Message', action: 'dm', handler: () => openDM(rel.user_id) },
        { label: 'View Profile', action: 'profile', handler: () => showUserProfile(rel.user_id) },
        { separator: true },
        { label: 'Remove Friend', action: 'remove', danger: true, handler: () => removeFriend(rel.user_id) },
        { label: 'Block', action: 'block', danger: true, handler: () => blockUser(rel.user_id) },
        { separator: true },
        { label: 'Report User', action: 'report', danger: true, handler: () => showReportUserModal(rel.user_id, rel.username) }
    ];

    ContextMenu.show(e.clientX, e.clientY, items);
}

/**
 * Show the report user modal
 * @param {string|number} userId - User ID
 * @param {string|null} username - Username
 */
export function showReportUserModal(userId, username = null) {
    let modal = document.getElementById("report-user-modal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "report-user-modal";
        modal.className = "modal";
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body">
                <div class="modal-header modal-header-has-close">
                    <h2>Report User</h2>
                    <button class="close-btn" data-close aria-label="Close report user dialog" title="Close report user dialog">&times;</button>
                </div>
                <div class="modal-body">
                    <p style="color: var(--text-muted); margin-bottom: 16px;">
                        Report this user for behavior that violates community guidelines.
                        Reports are reviewed by moderators.
                    </p>
                    <div class="report-user-info" style="margin-bottom: 16px; padding: 12px; background: var(--bg-tertiary); border-radius: 8px; display: flex; align-items: center; gap: 12px;">
                        <div class="report-user-avatar" style="width: 48px; height: 48px; border-radius: 50%; background: var(--accent);"></div>
                        <div class="report-user-name" style="font-weight: 600;"></div>
                    </div>
                    <div class="form-group">
                        <label for="report-user-category">Category</label>
                        <select id="report-user-category" class="form-input">
                            <option value="" disabled selected>Select a category…</option>
                            <option value="harassment">Harassment</option>
                            <option value="hate_speech">Hate Speech</option>
                            <option value="threats">Threats</option>
                            <option value="spam">Spam</option>
                            <option value="impersonation">Impersonation</option>
                            <option value="inappropriate">Inappropriate Behavior</option>
                            <option value="other">Other</option>
                        </select>
                        <small id="report-user-category-error" class="field-error" role="alert" aria-live="assertive"></small>
                    </div>
                    <div class="form-group">
                        <label for="report-user-reason">Reason</label>
                        <input type="text" id="report-user-reason" class="form-input" placeholder="Brief reason for report" maxlength="500">
                        <small id="report-user-reason-error" class="field-error" role="alert" aria-live="assertive"></small>
                    </div>
                    <div class="form-group">
                        <label for="report-user-details">Additional Details (optional)</label>
                        <textarea id="report-user-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" data-close>Cancel</button>
                    <button class="btn btn-danger" id="submit-user-report-btn">Submit Report</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector(".modal-overlay").addEventListener("click", () => closeModal("report-user-modal"));
        modal.querySelectorAll("[data-close]").forEach((btn) => {
            btn.addEventListener("click", () => closeModal("report-user-modal"));
        });
    }

    const nameEl = modal.querySelector(".report-user-name");
    const avatarEl = modal.querySelector(".report-user-avatar");
    nameEl.textContent = username || `User ${String(userId).slice(-4)}`;
    avatarEl.style.background = getAvatarColor(userId);

    if (typeof loadAvatarByUserId === 'function') {
        loadAvatarByUserId(avatarEl, userId);
    }

    modal.dataset.userId = userId;

    document.getElementById("report-user-category").value = "";
    document.getElementById("report-user-reason").value = "";
    document.getElementById("report-user-details").value = "";
    clearFieldError('report-user-category', 'report-user-category-error');
    clearFieldError('report-user-reason', 'report-user-reason-error');

    const submitBtn = document.getElementById("submit-user-report-btn");
    submitBtn.onclick = () => submitUserReport(modal);

    openModal("report-user-modal");
}

/**
 * Submit a user report
 * @param {HTMLElement} modal - Report modal element
 */
export async function submitUserReport(modal) {
    clearFieldError('report-user-reason', 'report-user-reason-error');
    clearFieldError('report-user-category', 'report-user-category-error');
    const userId = modal.dataset.userId;
    const category = document.getElementById("report-user-category").value;
    const reason = document.getElementById("report-user-reason").value.trim();
    const details = document.getElementById("report-user-details").value.trim();

    if (!reason) {
        flagFieldError('report-user-reason', 'report-user-reason-error', 'Please provide a reason for the report');
        window.showToast("Please provide a reason for the report", "error");
        return;
    }

    if (!category) {
        flagFieldError('report-user-category', 'report-user-category-error', 'Please select a category');
        return;
    }

    const submitBtn = document.getElementById("submit-user-report-btn");
    submitBtn.disabled = true;
    submitBtn.dataset.originalText = "Submit Report";
    submitBtn.innerHTML = window.renderSpinner('sm') + " Submitting...";
    // The report POST is in flight: expose it to assistive tech just like the
    // sibling async submit handlers (status, presence, enhanced report) do.
    // Both the button and the dialog region carry aria-busy until settle.
    submitBtn.setAttribute?.("aria-busy", "true");
    modal.setAttribute?.("aria-busy", "true");

    try {
        const result = await PlexiAPI.reportUser(
            userId,
            reason,
            category,
            details || null,
            null
        );

        if (result.error) {
            window.showToast("Failed to submit report: " + result.error.message, "error");
        } else {
            window.showToast("Report submitted successfully. Thank you for helping keep the community safe.", "success");
            closeModal("report-user-modal");
        }
    } catch {
        window.showToast("Failed to submit report", "error");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit Report";
        submitBtn.removeAttribute?.("aria-busy");
        modal.removeAttribute?.("aria-busy");
    }
}
