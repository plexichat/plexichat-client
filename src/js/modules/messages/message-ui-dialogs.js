/**
 * Message dialogs and previews.
 *
 * PDF preview, image/report dialogs and the readers list. Extracted from
 * message-ui.js; `installMessageDialogs(api)` installs them on the same
 * `window.MessageUI` object, so every call site is unchanged.
 */

import { escapeAttribute, escapeHtml, sanitizeMessageHtml, sanitizeUrl, setSafeInnerHtml } from './message-sanitize.js';
import { openModal, closeModal } from '../../ui/modal.js';

export function installMessageDialogs(api) {
    Object.assign(api, {
        openPdfPreview(url, filename) {
            let modal = document.getElementById("pdf-preview-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "pdf-preview-modal";
                modal.className = "modal";
                modal.setAttribute("aria-labelledby", "pdf-preview-title");
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-large"><div class="modal-header modal-header-has-close"><h2 id="pdf-preview-title">PDF Preview</h2><button class="close-btn" data-close aria-label="Close PDF preview">&times;</button></div><div class="pdf-preview-body"><iframe id="pdf-preview-iframe" src="about:blank" title="PDF Preview" frameborder="0" sandbox=""></iframe></div><div class="modal-actions"><a id="pdf-download-btn" href="" download="" class="btn btn-primary"><svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>Download</a><button class="btn btn-secondary" data-close>Close</button></div></div>`;
                document.body.appendChild(modal);
                // Route through the shared modal stack so Escape, the Tab
                // trap and background inert are identical to every other
                // dialog. Local teardown still releases the blob URL and
                // resets the frame before the shared closeModal hides it.
                const closePdfPreview = () => {
                    const iframe = document.getElementById("pdf-preview-iframe");
                    if (iframe) {
                        // WCAG 4.1.2: name the frame after the document it presents.
                        iframe.title = "PDF preview: " + (filename || "document.pdf");
                        if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
                        iframe._oldUrl = null;
                        iframe.src = "about:blank";
                    }
                    closeModal("pdf-preview-modal");
                };
                modal.querySelector(".modal-overlay").addEventListener("click", closePdfPreview);
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", closePdfPreview));
                // Escape belongs to the central topmost-modal handler once the
                // app has bound it. Keep a local fallback for hosts/tests that
                // open this dialog directly, deferred exactly like the eight
                // feature dialogs routed in f18015af.
                document.addEventListener("keydown", (e) => {
                    if (document.documentElement.dataset.modalCloseHandlersBound === "true") return;
                    if (e.key !== "Escape") return;
                    if (modal.classList.contains("hidden")) return;
                    e.preventDefault();
                    closePdfPreview();
                });
            }
            document.getElementById("pdf-preview-title").textContent = filename || "PDF Preview";
            const iframe = document.getElementById("pdf-preview-iframe");
            // Central Escape closes through the shared stack, bypassing the
            // local teardown; release the previous blob URL here too so a new
            // preview never accumulates stale object URLs.
            if (iframe._oldUrl && typeof URL.revokeObjectURL === "function") {
                URL.revokeObjectURL(iframe._oldUrl);
                iframe._oldUrl = null;
            }
            iframe.src = "about:blank";
            let resolvedUrl = url;
            const apiBase = (window.PLEXICHAT_API_URL || "").replace(/\/api\/v1\/?$/, "");
            if (resolvedUrl.startsWith("/api/") || resolvedUrl.startsWith("/")) {
                resolvedUrl = `${apiBase}${resolvedUrl.startsWith("/") ? "" : "/"}${resolvedUrl}`;
            }

            window.PlexiAPI.fetchMediaSecure(resolvedUrl)
                .then(result => {
                    if (result.error) throw new Error(result.error.message);
                    const blobUrl = result.url;
                    iframe.src = blobUrl;
                    const btn = document.getElementById("pdf-download-btn");
                    btn.href = blobUrl;
                    btn.download = filename || "document.pdf";
                    if (iframe._oldUrl) URL.revokeObjectURL(iframe._oldUrl);
                    iframe._oldUrl = blobUrl;
                })
                .catch(err => {
                    const dl = resolvedUrl + (resolvedUrl.includes('?') ? '&' : '?') + 'download=1';
                    const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
                    const safeDl = escAttr(dl);
                    const safeErr = escapeHtml(err.message || 'The PDF could not be loaded for preview.');
                    iframe.srcdoc = sanitizeMessageHtml(`<div style="color: #eaeaea; background: #1a1a2e; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; font-family: sans-serif; text-align: center; padding: 20px;"><svg viewBox="0 0 24 24" fill="#e94560" width="48" height="48" style="margin-bottom: 15px;"><path d="M13 14h-2V9h2v5zm0 4h-2v-2h2v2zm-12 3h22L12 2 1 21z"/></svg><div style="font-size: 18px; font-weight: bold; margin-bottom: 10px;">Unable to preview PDF</div><div style="font-size: 14px; opacity: 0.8; margin-bottom: 20px;">${safeErr}</div><a href="${safeDl}" target="_blank" rel="noopener noreferrer" aria-label="Download File Instead (opens in a new tab)" style="background: #e94560; color: white; text-decoration: none; padding: 10px 20px; border-radius: 4px; font-weight: bold;">Download File Instead</a></div>`);
                    // Ensure sandbox even if iframe was created before the fix
                    try { iframe.setAttribute('sandbox', ''); } catch {}
                    const btn = document.getElementById("pdf-download-btn"); btn.href = dl; btn.download = filename || "document.pdf";
                });
            openModal("pdf-preview-modal");
        },

        showReportContentModal(message, preselectedAttachmentIndex = null) {
            let modal = document.getElementById("report-content-modal");
            if (!modal) {
                modal = document.createElement("div");
                modal.id = "report-content-modal";
                modal.className = "modal";
                modal.innerHTML = `<div class="modal-overlay"></div><div class="modal-content modal-content-has-body"><div class="modal-header modal-header-has-close"><h2>Report Content</h2><button class="close-btn" data-close aria-label="Close report content dialog" title="Close report content dialog">&times;</button></div><div class="modal-body"><p style="color: var(--text-muted); margin-bottom: 16px;">Report this content for violating community guidelines. Reports are reviewed by moderators.</p><div id="report-image-preview" style="margin-bottom: 16px; display: none;"><img id="report-preview-img" alt="Selected attachment preview" style="max-width: 200px; max-height: 150px; border-radius: 8px; border: 1px solid var(--border-color);"></div><div class="form-group"><label for="report-attachment">Attachment</label><select id="report-attachment" class="form-input"></select></div><div class="form-group"><label for="report-reason">Reason</label><select id="report-reason" class="form-input"><option value="inappropriate">Inappropriate Content</option><option value="harassment">Harassment</option><option value="spam">Spam</option><option value="illegal">Illegal Content</option><option value="malware">Malware/Virus</option><option value="csam">Child Safety Concern</option><option value="other">Other</option></select></div><div class="form-group"><label for="report-details">Additional Details (optional)</label><textarea id="report-details" class="form-input" rows="3" placeholder="Provide any additional context..."></textarea></div><div class="form-group report-block-group" style="margin-top: 16px; padding: 12px; background: var(--bg-secondary); border-radius: 8px;"><label style="display: flex; align-items: center; gap: 8px; cursor: pointer;"><input type="checkbox" id="report-block-uploader" style="width: 18px; height: 18px;"><span>Request to block uploader from future uploads</span></label><p style="color: var(--text-muted); font-size: 12px; margin-top: 4px; margin-left: 26px;">Moderators will review this request. Use for repeat offenders.</p></div></div><div class="modal-actions"><button class="btn btn-secondary" data-close>Cancel</button><button class="btn btn-danger" id="submit-report-btn">Submit Report</button></div></div>`;
                document.body.appendChild(modal);
                modal.querySelector(".modal-overlay").addEventListener("click", () => modal.classList.add("hidden"));
                modal.querySelectorAll("[data-close]").forEach(btn => btn.addEventListener("click", () => modal.classList.add("hidden")));
                document.getElementById("report-attachment").addEventListener("change", () => this.updateReportPreview(modal));
            }
            const sel = document.getElementById("report-attachment");
            sel.innerHTML = "";
            (message.attachments || []).forEach((att, i) => {
                const opt = document.createElement("option");
                opt.value = String(i);
                opt.dataset.hash = String(att.hash || att.checksum || "");
                opt.dataset.url = String(att.url || "");
                opt.textContent = att.filename || `Attachment ${i + 1}`;
                sel.appendChild(opt);
            });
            if (preselectedAttachmentIndex !== null) sel.value = preselectedAttachmentIndex;
            modal.dataset.messageId = message.id; modal.dataset.authorId = message.author_id; modal.dataset.attachments = JSON.stringify(message.attachments);
            document.getElementById("report-reason").value = "inappropriate"; document.getElementById("report-details").value = ""; document.getElementById("report-block-uploader").checked = false;
            this.updateReportPreview(modal);
            document.getElementById("submit-report-btn").onclick = () => this.submitContentReport(modal, message);
            modal.classList.remove("hidden");
            // The "Report Attachment" context-menu action opens this dialog
            // appended to document.body, far from the message row that
            // triggered it. Focus used to stay on the trigger, so keyboard
            // users had to Tab through the whole app behind the overlay to
            // reach the form or its dismiss controls. Land focus on the
            // first real control as soon as the dialog opens.
            modal.querySelector("#report-attachment")?.focus?.();
        },

        updateReportPreview() {
            const sel = document.getElementById("report-attachment"), pre = document.getElementById("report-image-preview"), img = document.getElementById("report-preview-img");
            if (!sel || !pre || !img) return;
            const url = sel.options[sel.selectedIndex]?.dataset?.url;
            const safeUrl = this.safeImagePreviewUrl(url);
            if (safeUrl) {
                img.src = safeUrl;
                pre.style.display = "block";
            } else {
                // Drop any URL left on the element by a previous selection so a
                // hostile attachment can never keep a live off-site load going.
                img.removeAttribute("src");
                pre.style.display = "none";
            }
        },

        /**
         * Attachment URLs arrive with the message payload and are untrusted.
         * The extension-only check in isImageUrl() is not a scheme gate:
         * `javascript:...jpg`, `data:image/svg+xml,...png` and other hostile
         * schemes all contain an image extension and used to be assigned
         * straight to the <img src> sink. Resolve against the page origin and
         * allow only known image-safe schemes before assigning (the same gate
         * renderReadersList() uses for avatars below).
         */
        safeImagePreviewUrl(url) {
            if (!url || !this.isImageUrl(url)) return "";
            const trimmed = String(url).trim();
            // `sanitizeUrl` resolves with `new URL(...)`, which strips ASCII
            // control characters before parsing. A tab between the leading
            // slash and the host therefore turns the value into the off-site
            // authority "//evil.example/x.jpg" *after* the leading-separator
            // check below has already accepted it as a relative path. Reject
            // raw control characters so a hostile attachment cannot smuggle
            // an off-site image load past this gate (same rule as the message
            // URL gates).
            for (let i = 0; i < trimmed.length; i += 1) {
                const code = trimmed.charCodeAt(i);
                if (code <= 0x1F || code === 0x7F) return "";
            }
            // Protocol-relative (and its backslash spellings, which the URL
            // parser reads as slashes) inherits the page scheme and loads an
            // off-site host — the same tracking/referrer leak the message URL
            // gates reject. Refuse it here too.
            if (/^[/\\][/\\]/.test(trimmed)) return "";
            const resolved = sanitizeUrl(trimmed, ["http:", "https:", "blob:"]);
            if (!resolved || !/^(https?:|blob:)/i.test(resolved)) return "";
            return resolved;
        },

        isImageUrl(url) {
            if (!url) return false;
            return ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg'].some(ext => url.toLowerCase().includes(ext));
        },

        showReportImageModal(message, attachmentIndex) { this.showReportContentModal(message, attachmentIndex); },

        async submitContentReport(modal, message) {
            const idx = parseInt(document.getElementById("report-attachment").value, 10), reason = document.getElementById("report-reason").value, det = document.getElementById("report-details").value.trim(), block = document.getElementById("report-block-uploader").checked;
            // dataset.attachments is serialized by showReportContentModal; a
            // truncated or missing value used to throw here, outside the try
            // below, so the click produced no toast and no reset at all.
            let atts = [];
            try {
                const parsed = JSON.parse(modal.dataset.attachments || "[]");
                if (Array.isArray(parsed)) atts = parsed;
            } catch {
                // A truncated dataset must not abort the submit before the
                // toast/disabled-button handling below runs.
            }
            const att = atts[idx];
            if (!att) { window.showToast("Please select an attachment to report", "error"); return; }
            // The server requires hash_value >= 16 chars; the old 10-char
            // "URL_REPORT" fallback always 422'd. This constant keeps the
            // same intent ("no content hash available for this URL") in a
            // length the schema accepts.
            const hash = att.hash || att.checksum || "URL_REPORT_NO_HASH", btn = document.getElementById("submit-report-btn");
            btn.disabled = true; btn.textContent = "Submitting...";
            try {
                const r = await window.PlexiAPI?.reportContentHash(hash, reason, det || null, { uploaderId: message.author_id, messageId: message.id, attachmentUrl: att.url, blockUploader: block });
                if (r?.error) window.showToast("Failed to submit report: " + r.error.message, "error");
                else { window.showToast("Report submitted successfully.", "success"); modal.classList.add("hidden"); }
            } catch { window.showToast("Failed to submit report", "error"); } finally { btn.disabled = false; btn.textContent = "Submit Report"; }
        },

        showReadersList(message) {
            if (!message || !message.read_by || message.read_by.length === 0) return;
            let modal = document.getElementById('readers-modal');
            if (!modal) {
                modal = document.createElement('div'); modal.id = 'readers-modal'; modal.className = 'modal readers-modal';
                modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header modal-header-has-close">
                        <h2>Message Read By</h2>
                        <button class="close-btn" data-close aria-label="Close message readers dialog" title="Close message readers dialog">&times;</button>
                    </div>
                    <div class="readers-list" id="readers-list-content" tabindex="0" role="region" aria-label="Message readers"></div>
                </div>`;
                document.body.appendChild(modal);
                modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('readers-modal'));
                modal.querySelector('[data-close]').addEventListener('click', () => closeModal('readers-modal'));
            }

            modal.dataset.messageId = message.id;
            this.renderReadersList(message.read_by);
            openModal('readers-modal');
        },

        renderReadersList(readers) {
            const listContent = document.getElementById('readers-list-content');
            if (!listContent) return;

            const escAttr = typeof escapeAttribute === 'function' ? escapeAttribute : (typeof window.escapeAttribute === 'function' ? window.escapeAttribute : escapeHtml);
            const escHtml = typeof escapeHtml === 'function' ? escapeHtml : (typeof window.escapeHtml === 'function' ? window.escapeHtml : (v) => String(v ?? ''));
            const safeUrl = typeof sanitizeUrl === 'function' ? sanitizeUrl : (typeof window.sanitizeUrl === 'function' ? window.sanitizeUrl : (v) => String(v ?? ''));
            setSafeInnerHtml(listContent, `
            <div class="reader-section-header">Readers (${readers.length})</div>
            ${readers.map(u => {
                const uid = escAttr(String(u.id || u.user_id || ''));
                const avatarColor = getAvatarColor(u.id || u.user_id);
                const username = String(u.username || '');
                const initials = escHtml(username.charAt(0).toUpperCase() || '?');
                const rawAvatar = String(u.avatar_url || '');
                const sanitized = rawAvatar ? safeUrl(rawAvatar, ['http:', 'https:', 'blob:']) : '';
                // Only allow http/https/blob for avatars; reject javascript:/data: except image
                const allowed = sanitized && /^(https?:|blob:)/i.test(sanitized) ? sanitized : '';
                // The row is already named by its aria-label and by the
                // visible .reader-name, so the avatar is decorative: an empty
                // alt (and hidden initials) stops assistive tech from reading
                // the same username a second and third time.
                const avatarHtml = allowed ?
                    `<img src="${escAttr(allowed)}" alt="">` :
                    `<span class="avatar-initials" aria-hidden="true">${initials}</span>`;

                return `
                    <div class="reader-item" data-user-id="${uid}" role="button" tabindex="0" aria-label="View profile of ${escAttr(username)}">
                        <div class="reader-avatar" style="background: ${avatarColor}">
                            ${avatarHtml}
                        </div>
                        <span class="reader-name">${escHtml(username)}</span>
                    </div>`;
            }).join('')}
        `);

            // Add click handlers for profiles
            listContent.querySelectorAll('.reader-item').forEach(item => {
                item.addEventListener('click', () => {
                    const userId = item.dataset.userId;
                    const reader = readers.find(r => String(r.id || r.user_id) === userId);
                    if (reader && typeof window.showMemberProfile === 'function') {
                        window.showMemberProfile({
                            user_id: userId,
                            id: userId,
                            username: reader.username,
                            avatar_url: reader.avatar_url
                        });
                    }
                });
                item.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        item.click();
                    }
                });
            });
        },

        updateReadersList(message) {
            const modal = document.getElementById('readers-modal');
            if (!modal || modal.classList.contains('hidden')) return;

            if (String(modal.dataset.messageId) === String(message.id)) {
                if (message.read_by) {
                    this.renderReadersList(message.read_by);
                }
            }
        }
    });
}
