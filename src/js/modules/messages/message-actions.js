/**
 * Message Actions Module
 * Context menus, text copies, reporting messages, and pinned messages.
 * Extracted from message-ui.js
 */

const MessageActions = {
    /**
     * Show message context menu with reply, react, copy, pin, edit, delete, report.
     */
    showMessageContextMenu(e, message) {
        e.preventDefault();
        const isOwn = String(message.author_id) === String(AppState.currentUser?.id);
        const isPinned = message.pinned;
        const items = [
            { label: "Reply", action: "reply", icon: "arrow-bend-up-left", handler: () => { if (typeof window.setReplyTo === 'function') window.setReplyTo(message); } },
            { label: "Add Reaction", action: "react", icon: "smiley", handler: () => {
                const serverId = AppState.currentServer?.id;
                window.EmojiPicker?.show(e.clientX, e.clientY, (emoji) => {
                    if (typeof window.addReaction === 'function') window.addReaction(message.id, emoji);
                }, serverId);
            }},
            { label: "Copy Text", action: "copy", icon: "copy", handler: () => { navigator.clipboard.writeText(message.content || ""); if (typeof showToast === 'function') showToast("Copied to clipboard", "success"); } },
            { label: "Copy Message ID", action: "copy-id", icon: "hash", handler: () => { navigator.clipboard.writeText(message.id); if (typeof showToast === 'function') showToast("Message ID copied", "success"); } },
            { separator: true },
            { label: isPinned ? "Unpin Message" : "Pin Message", action: "pin", icon: "push-pin", handler: () => isPinned ? (typeof window.unpinMessage === 'function' ? window.unpinMessage(message.id) : null) : (typeof window.pinMessage === 'function' ? window.pinMessage(message.id) : null) },
        ];

        if (!isOwn) {
            items.push({ separator: true });
            items.push({ label: "Report Message", action: "report-message", danger: true, icon: "flag", handler: () => this.showReportMessageModal(message) });
            if (message.attachments && message.attachments.length > 0) {
                items.push({ label: "Report Attachment", action: "report-attachment", danger: true, icon: "flag", handler: () => this.showReportContentModal(message) });
            }
        }

        if (isOwn) {
            items.push({ separator: true });
            items.push({ label: "Edit", action: "edit", icon: "pencil-simple", handler: () => { if (typeof window.startEditMessage === 'function') window.startEditMessage(message); } });
            items.push({ label: "Delete", action: "delete", danger: true, icon: "trash", handler: () => { if (typeof window.deleteMessage === 'function') window.deleteMessage(message.id); } });
        }

        if (typeof window.ContextMenu !== 'undefined') {
            window.ContextMenu.show(e.clientX, e.clientY, items);
        }
    },

    /** Show pinned messages modal */
    async showPinnedMessages() {
        if (!AppState.currentChannel) { if (typeof showToast === 'function') showToast("Select a channel first", "error"); return; }
        const result = await window.PlexiAPI?.getPinnedMessages(AppState.currentChannel.id);
        if (result?.error) { if (typeof showToast === 'function') showToast("Failed to load pinned messages: " + result.error.message, "error"); return; }
        this.showPinnedMessagesModal(Array.isArray(result) ? result : []);
    },

    showPinnedMessagesModal(messages) {
        let modal = document.getElementById("pinned-messages-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "pinned-messages-modal";
            modal.className = "modal hidden";
            modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Pinned Messages</h2><button class="close-btn" data-close>&times;</button></div><div class="pinned-messages-list" id="pinned-messages-list"></div></div>`;
            document.body.appendChild(modal);
            modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
            modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
        }
        const list = modal.querySelector("#pinned-messages-list");
        if (messages.length === 0) list.innerHTML = '<div class="empty-state"><p>No pinned messages in this channel.</p></div>';
        else {
            list.innerHTML = messages.map(msg => `<div class="pinned-message" data-message-id="${msg.id}"><div class="pinned-message-header"><span class="pinned-author">${escapeHtml(msg.author_username || "Unknown")}</span><span class="pinned-time">${formatTimestamp(msg.created_at)}</span></div><div class="pinned-content">${escapeHtml(msg.content || "")}</div><div class="pinned-actions"><button class="btn btn-small btn-secondary jump-btn">Jump to Message</button><button class="btn btn-small btn-secondary unpin-btn">Unpin</button></div></div>`).join("");
            list.querySelectorAll(".pinned-message").forEach(el => {
                const id = el.dataset.messageId;
                el.querySelector(".jump-btn").addEventListener("click", () => { modal.classList.add("hidden"); if (typeof window.scrollToMessage === 'function') window.scrollToMessage(id); });
                el.querySelector(".unpin-btn").addEventListener("click", async () => { if (typeof window.unpinMessage === 'function') await window.unpinMessage(id); el.remove(); if (list.querySelectorAll(".pinned-message").length === 0) list.innerHTML = '<div class="empty-state"><p>No pinned messages in this channel.</p></div>'; });
            });
        }
        modal.classList.remove("hidden");
    },

    /** Show report message modal */
    showReportMessageModal(message) {
        let modal = document.getElementById("report-message-modal");
        if (!modal) {
            modal = document.createElement("div");
            modal.id = "report-message-modal";
            modal.className = "modal";
            modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content"><div class="modal-header"><h2>Report Message</h2><button class="close-btn" data-close>&times;</button></div><div class="modal-body"><p style="color:var(--text-muted);margin-bottom:16px;">Report this message for violating community guidelines.</p><div class="report-message-preview"><div class="report-preview-author"></div><div class="report-preview-content"></div></div><div class="form-group"><label for="report-msg-category">Category</label><select id="report-msg-category" class="form-input"><option value="harassment">Harassment</option><option value="hate_speech">Hate Speech</option><option value="threats">Threats</option><option value="spam">Spam</option><option value="inappropriate">Inappropriate</option><option value="illegal">Illegal</option><option value="impersonation">Impersonation</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-msg-reason">Reason</label><input type="text" id="report-msg-reason" class="form-input" maxlength="500"></div><div class="form-group"><label for="report-msg-details">Additional Details</label><textarea id="report-msg-details" class="form-input" rows="3"></textarea></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-msg-report-btn">Submit Report</button></div></div>`;
            document.body.appendChild(modal);
            modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
            modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
        }
        modal.querySelector(".report-preview-author").textContent = message.author_username || `User ${String(message.author_id).slice(-4)}`;
        modal.querySelector(".report-preview-content").textContent = message.content ? (message.content.length > 200 ? message.content.slice(0, 200) + "..." : message.content) : "(No text content)";
        modal.dataset.messageId = message.id;
        modal.dataset.channelId = AppState.currentChannel?.id || "";
        modal.dataset.serverId = AppState.currentServer?.id || "";
        modal.dataset.authorId = message.author_id;
        document.getElementById("submit-msg-report-btn").onclick = () => this.submitMessageReport(modal);
        modal.classList.remove("hidden");
    },

    async submitMessageReport(modal) {
        const mid = modal.dataset.messageId, cid = modal.dataset.channelId, sid = modal.dataset.serverId || null;
        const cat = document.getElementById("report-msg-category").value, reason = document.getElementById("report-msg-reason").value.trim(), det = document.getElementById("report-msg-details").value.trim();
        if (!reason) { if (typeof showToast === 'function') showToast("Please provide a reason", "error"); return; }
        const btn = document.getElementById("submit-msg-report-btn"); btn.disabled = true; btn.textContent = "Submitting...";
        try {
            const r = await window.PlexiAPI?.reportMessage(mid, cid, reason, cat, det || null, sid);
            if (r?.error) { if (typeof showToast === 'function') showToast("Failed: " + r.error.message, "error"); }
            else { if (typeof showToast === 'function') showToast("Report submitted.", "success"); modal.classList.add("hidden"); }
        } catch { if (typeof showToast === 'function') showToast("Failed", "error"); }
        finally { btn.disabled = false; btn.textContent = "Submit Report"; }
    },

    /** Show report content modal (for attachments) */
    showReportContentModal(message, preselectedAttachmentIndex = null) {
        // Simplified - delegates to existing UI in message-ui.js
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showReportContentModal === 'function') {
            window.MessageUI.showReportContentModal(message, preselectedAttachmentIndex);
        }
    },

    /** Show readers list modal */
    showReadersList(message) {
        if (!message || !message.read_by || message.read_by.length === 0) return;
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showReadersList === 'function') {
            window.MessageUI.showReadersList(message);
        }
    },

    /** Show search modal */
    showSearchModal() {
        if (typeof window.MessageUI !== 'undefined' && typeof window.MessageUI.showSearchModal === 'function') {
            window.MessageUI.showSearchModal();
        }
    }
};

// Attach to window
window.MessageActions = MessageActions;
window.showMessageContextMenu = (e, msg) => MessageActions.showMessageContextMenu(e, msg);
window.showPinnedMessages = () => MessageActions.showPinnedMessages();

export { MessageActions };
