/**
 * PlexiChat Feature Expansion UI
 * Provides interactive UI components for new backend features
 */

var PlexiFeatures = window.PlexiFeatures || {

    // ==================== Channel Ratchet (server-managed encryption) ====================

    _ratchetFeatureCache: null,
    _ratchetFeatureCheckedAt: 0,

    /**
     * Returns true when the server license feature
     * `channel_ratchet_encryption` is enabled for the current user.
     * The result is cached in memory for 60 seconds.
     */
    async isChannelRatchetEnabled(force = false) {
        const now = Date.now();
        if (!force && this._ratchetFeatureCache !== null && (now - this._ratchetFeatureCheckedAt) < 60000) {
            return this._ratchetFeatureCache;
        }
        let enabled = false;
        try {
            if (typeof PlexiAPI !== 'undefined' && typeof PlexiAPI.getMyFeatures === 'function') {
                const result = await PlexiAPI.getMyFeatures();
                if (result && !result.error) {
                    const features = result.features || result;
                    if (Array.isArray(features)) {
                        enabled = features.some((f) => {
                            if (typeof f === 'string') return f === 'channel_ratchet_encryption';
                            return f && (f.name === 'channel_ratchet_encryption' || f.key === 'channel_ratchet_encryption');
                        });
                    } else if (features && typeof features === 'object') {
                        enabled = Boolean(features.channel_ratchet_encryption);
                    }
                }
            }
        } catch {
            enabled = false;
        }
        this._ratchetFeatureCache = enabled;
        this._ratchetFeatureCheckedAt = now;
        return enabled;
    },

    /**
     * Fetch the active ratchet interval for a channel. Returns
     * null when the feature is disabled or the channel has no
     * active interval.
     */
    async getChannelRatchetSnapshot(channelId) {
        if (!channelId) return null;
        if (typeof PlexiAPI === 'undefined' || typeof PlexiAPI.getChannelRatchet !== 'function') {
            return null;
        }
        if (!(await this.isChannelRatchetEnabled())) {
            return null;
        }
        try {
            const result = await PlexiAPI.getChannelRatchet(channelId);
            if (result && !result.error && result.interval) {
                if (window.cacheChannelRatchetInterval) {
                    window.cacheChannelRatchetInterval(channelId, result.interval);
                }
                return result.interval;
            }
        } catch {
            return null;
        }
        return null;
    },

    // ==================== Bookmarks ====================

    async showBookmarksModal(conversationId = null) {
        const result = await PlexiAPI.listBookmarks(conversationId);
        if (result.error) {
            showToast('Failed to load bookmarks: ' + result.error.message, 'error');
            return;
        }

        const bookmarks = result.bookmarks || result || [];
        let modal = document.getElementById('bookmarks-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'bookmarks-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-large">
                    <div class="modal-header">
                        <h2><i class="ph ph-bookmark"></i> Bookmarks</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <div id="bookmarks-list" class="feature-list"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
        }

        const list = modal.querySelector('#bookmarks-list');
        if (bookmarks.length === 0) {
            list.innerHTML = '<div class="feature-empty">No bookmarks yet. Right-click a message to bookmark it.</div>';
        } else {
            list.innerHTML = bookmarks.map(bm => `
                <div class="feature-list-item" data-bookmark-id="${escapeAttribute(bm.id)}" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" data-bookmark-conv-id="${escapeAttribute(bm.conversation_id)}">
                    <div class="feature-item-icon"><i class="ph ph-bookmark"></i></div>
                    <div class="feature-item-content">
                        <div class="feature-item-title">${escapeHtml(bm.label || (bm.message_content || '').substring(0, 80) || 'Bookmarked message')}</div>
                        <div class="feature-item-preview">${escapeHtml((bm.message_content || '').substring(0, 120))}</div>
                        <div class="feature-item-meta">${formatTimestamp(bm.created_at)}</div>
                    </div>
                    <button class="icon-btn feature-item-remove" data-bookmark-msg-id="${escapeAttribute(bm.message_id)}" title="Remove bookmark">&times;</button>
                </div>
            `).join('');

            list.querySelectorAll('.feature-item-remove').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const msgId = btn.dataset.bookmarkMsgId;
                    const res = await PlexiAPI.removeBookmark(msgId);
                    if (!res.error) {
                        btn.closest('.feature-list-item').remove();
                        showToast('Bookmark removed', 'success');
                    } else {
                        showToast('Failed to remove bookmark', 'error');
                    }
                });
            });

            // Clicking a bookmark navigates to its message and highlights it.
            list.querySelectorAll('.feature-list-item[data-bookmark-id]').forEach(row => {
                row.addEventListener('click', async (e) => {
                    // Ignore clicks that originate from the remove (×) button.
                    if (e.target.closest('.feature-item-remove')) return;
                    const msgId = row.dataset.bookmarkMsgId;
                    const convId = row.dataset.bookmarkConvId;
                    if (!msgId) return;
                    modal.classList.add('hidden');
                    const currentChannelId = AppState.currentChannel?.id;
                    // If the bookmark lives in another channel/DM, switch to it
                    // using the same navigation the sidebar uses, then wait for
                    // the messages to load before scrolling/highlighting.
                    if (convId && String(convId) !== String(currentChannelId)) {
                        try {
                            if (typeof window.selectChannel === 'function') {
                                await window.selectChannel(convId);
                            } else if (typeof selectChannel === 'function') {
                                await selectChannel(convId);
                            }
                        } catch (err) {
                            console.warn('Failed to switch channel for bookmark:', err);
                        }
                    }
                    if (typeof window.scrollToMessage === 'function') {
                        window.scrollToMessage(msgId);
                    }
                });
            });
        }

        modal.classList.remove('hidden');
    },

    async addBookmarkFromMessage(message) {
        const label = prompt('Bookmark label (optional):') || null;
        const channelId = AppState.currentChannel?.id;
        if (!channelId) return;

        const result = await PlexiAPI.addBookmark(message.id, channelId, label);
        if (result.error) {
            showToast('Failed to bookmark: ' + result.error.message, 'error');
        } else {
            showToast('Message bookmarked!', 'success');
        }
    },

    // ==================== Scheduled Messages ====================

    async showScheduledMessagesModal() {
        const channelId = AppState.currentChannel?.id;
        const result = await PlexiAPI.listScheduledMessages(channelId);
        if (result.error) {
            showToast('Failed to load scheduled messages: ' + result.error.message, 'error');
            return;
        }

        const messages = result.scheduled_messages || result || [];
        let modal = document.getElementById('scheduled-messages-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'scheduled-messages-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-large">
                    <div class="modal-header">
                        <h2><i class="ph ph-clock"></i> Scheduled Messages</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <button class="btn btn-primary btn-sm" id="create-scheduled-msg-btn" style="margin-bottom:12px;">+ Schedule a Message</button>
                        <div id="scheduled-messages-list" class="feature-list"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
            modal.querySelector('#create-scheduled-msg-btn').addEventListener('click', () => {
                PlexiFeatures.showCreateScheduledMessageForm();
            });
        }

        const list = modal.querySelector('#scheduled-messages-list');
        if (messages.length === 0) {
            list.innerHTML = '<div class="feature-empty">No scheduled messages. Click the button above to schedule one.</div>';
        } else {
            list.innerHTML = messages.map(msg => `
                <div class="feature-list-item" data-scheduled-id="${escapeAttribute(msg.id)}">
                    <div class="feature-item-icon"><i class="ph ph-clock"></i></div>
                    <div class="feature-item-content">
                        <div class="feature-item-title">${escapeHtml((msg.content || '').substring(0, 80))}</div>
                        <div class="feature-item-meta">Scheduled for: ${formatTimestamp(msg.scheduled_at)}</div>
                    </div>
                    <button class="icon-btn feature-item-remove" data-scheduled-id="${escapeAttribute(msg.id)}" title="Cancel scheduled message">&times;</button>
                </div>
            `).join('');

            list.querySelectorAll('.feature-item-remove').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    e.stopPropagation();
                    const id = btn.dataset.scheduledId;
                    const res = await PlexiAPI.cancelScheduledMessage(id);
                    if (!res.error) {
                        btn.closest('.feature-list-item').remove();
                        showToast('Scheduled message cancelled', 'success');
                    } else {
                        showToast('Failed to cancel', 'error');
                    }
                });
            });
        }

        modal.classList.remove('hidden');
    },

    showCreateScheduledMessageForm() {
        let form = document.getElementById('create-scheduled-form');
        if (form) form.remove();

        form = document.createElement('div');
        form.id = 'create-scheduled-form';
        form.className = 'feature-inline-form';
        form.innerHTML = `
            <div class="form-group">
                <label>Message Content</label>
                <textarea id="sched-msg-content" class="form-input" rows="3" placeholder="Type your message..."></textarea>
            </div>
            <div class="form-row">
                <div class="form-group col">
                    <label>Date</label>
                    <input type="date" id="sched-msg-date" class="form-input" min="${new Date().toISOString().split('T')[0]}">
                </div>
                <div class="form-group col">
                    <label>Time</label>
                    <input type="time" id="sched-msg-time" class="form-input">
                </div>
            </div>
            <div class="form-actions" style="margin-top:8px;">
                <button class="btn btn-secondary btn-sm" id="cancel-sched-btn">Cancel</button>
                <button class="btn btn-primary btn-sm" id="submit-sched-btn">Schedule</button>
            </div>
        `;

        const list = document.querySelector('#scheduled-messages-list');
        if (list) list.parentElement.insertBefore(form, list);

        form.querySelector('#cancel-sched-btn').addEventListener('click', () => form.remove());
        form.querySelector('#submit-sched-btn').addEventListener('click', async () => {
            const content = form.querySelector('#sched-msg-content').value.trim();
            const dateVal = form.querySelector('#sched-msg-date').value;
            const timeVal = form.querySelector('#sched-msg-time').value;

            if (!content) { showToast('Please enter a message', 'error'); return; }
            if (!dateVal || !timeVal) { showToast('Please select date and time', 'error'); return; }

            const scheduledAt = Math.floor(new Date(`${dateVal}T${timeVal}`).getTime() / 1000);
            if (scheduledAt <= Date.now() / 1000) { showToast('Must be in the future', 'error'); return; }

            const channelId = AppState.currentChannel?.id;
            if (!channelId) { showToast('No channel selected', 'error'); return; }

            const result = await PlexiAPI.createScheduledMessage(channelId, content, scheduledAt);
            if (result.error) {
                showToast('Failed: ' + result.error.message, 'error');
            } else {
                showToast('Message scheduled!', 'success');
                form.remove();
                PlexiFeatures.showScheduledMessagesModal();
            }
        });
    },

    // ==================== Message Forwarding ====================

    async showForwardModal(message) {
        let modal = document.getElementById('forward-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'forward-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header">
                        <h2><i class="ph ph-arrow-bend-up-right"></i> Forward Message</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <div class="feature-forward-preview" id="forward-preview"></div>
                        <div class="form-group">
                            <label>Select Target Conversation</label>
                            <select id="forward-target" class="form-input">
                                <option value="">Loading channels...</option>
                            </select>
                        </div>
                        <div id="forward-error" class="error-message"></div>
                    </div>
                    <div class="modal-actions">
                        <button class="btn btn-secondary" data-close>Cancel</button>
                        <button class="btn btn-primary" id="confirm-forward-btn">Forward</button>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
        }

        const preview = modal.querySelector('#forward-preview');
        preview.innerHTML = `
            <div class="feature-forward-msg">
                <strong>${escapeHtml(message.author_username || 'Unknown')}</strong>
                <p>${escapeHtml((message.content || '').substring(0, 200))}</p>
            </div>
        `;

        const select = modal.querySelector('#forward-target');
        select.innerHTML = '<option value="">Select a channel...</option>';

        // Populate with DM channels and server channels
        try {
            const dmResult = await PlexiAPI.getDMChannels();
            if (!dmResult.error && Array.isArray(dmResult)) {
                dmResult.forEach(ch => {
                    const name = ch.name || ch.recipient?.username || 'DM';
                    select.innerHTML += `<option value="${ch.id}">${escapeHtml(name)}</option>`;
                });
            }
        } catch {}

        Object.entries(AppState.channels).forEach(([serverId, channels]) => {
            if (Array.isArray(channels) && channels.length > 0) {
                const server = AppState.servers.find(s => String(s.id) === String(serverId));
                const serverName = server?.name || 'Server';
                channels.filter(c => c.channel_type === 'text').forEach(ch => {
                    select.innerHTML += `<option value="${ch.id}"># ${escapeHtml(serverName)} / ${escapeHtml(ch.name)}</option>`;
                });
            }
        });

        modal.querySelector('#confirm-forward-btn').onclick = async () => {
            const targetId = select.value;
            if (!targetId) { showToast('Select a target', 'error'); return; }

            const result = await PlexiAPI.forwardMessage(message.id, targetId);
            if (result.error) {
                modal.querySelector('#forward-error').textContent = result.error.message;
            } else {
                showToast('Message forwarded!', 'success');
                modal.classList.add('hidden');
            }
        };

        modal.classList.remove('hidden');
    },

    // ==================== User Profile Editing ====================

    async showEditProfileModal() {
        let modal = document.getElementById('edit-profile-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'edit-profile-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-large">
                    <div class="modal-header">
                        <h2><i class="ph ph-user"></i> Edit Profile</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <form id="edit-profile-form">
                        <div class="form-group">
                            <label for="profile-bio">Bio</label>
                            <textarea id="profile-bio" class="form-input" rows="3" maxlength="1000" placeholder="Tell the world about yourself..."></textarea>
                        </div>
                        <div class="form-row">
                            <div class="form-group col">
                                <label for="profile-status">Custom Status</label>
                                <input type="text" id="profile-status" class="form-input" maxlength="128" placeholder="What are you up to?">
                            </div>
                            <div class="form-group col">
                                <label for="profile-status-emoji">Status Emoji</label>
                                <input type="text" id="profile-status-emoji" class="form-input" maxlength="32" placeholder="💻">
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group col">
                                <label for="profile-pronouns">Pronouns</label>
                                <input type="text" id="profile-pronouns" class="form-input" maxlength="40" placeholder="they/them">
                            </div>
                            <div class="form-group col">
                                <label for="profile-location">Location</label>
                                <input type="text" id="profile-location" class="form-input" maxlength="100" placeholder="San Francisco, CA">
                            </div>
                        </div>
                        <div class="form-group">
                            <label for="profile-timezone">Timezone</label>
                            <input type="text" id="profile-timezone" class="form-input" maxlength="64" placeholder="America/Los_Angeles">
                        </div>
                        <div class="settings-card">
                            <h3>Social Links</h3>
                            <div class="form-group">
                                <label for="profile-github">GitHub</label>
                                <input type="url" id="profile-github" class="form-input" placeholder="https://github.com/username">
                            </div>
                            <div class="form-group">
                                <label for="profile-twitter">Twitter</label>
                                <input type="url" id="profile-twitter" class="form-input" placeholder="https://twitter.com/username">
                            </div>
                            <div class="form-group">
                                <label for="profile-website">Website</label>
                                <input type="url" id="profile-website" class="form-input" placeholder="https://yoursite.com">
                            </div>
                        </div>
                        <div id="edit-profile-error" class="error-message"></div>
                        <div class="modal-actions">
                            <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                            <button type="submit" class="btn btn-primary">Save Profile</button>
                        </div>
                    </form>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

            modal.querySelector('#edit-profile-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const errorEl = modal.querySelector('#edit-profile-error');
                errorEl.textContent = '';

                const socialLinks = [];
                const github = modal.querySelector('#profile-github').value.trim();
                const twitter = modal.querySelector('#profile-twitter').value.trim();
                const website = modal.querySelector('#profile-website').value.trim();
                if (github) socialLinks.push({ platform: 'github', url: github });
                if (twitter) socialLinks.push({ platform: 'twitter', url: twitter });
                if (website) socialLinks.push({ platform: 'website', url: website });

                const data = {
                    bio: modal.querySelector('#profile-bio').value.trim() || null,
                    status: modal.querySelector('#profile-status').value.trim() || null,
                    status_emoji: modal.querySelector('#profile-status-emoji').value.trim() || null,
                    pronouns: modal.querySelector('#profile-pronouns').value.trim() || null,
                    location: modal.querySelector('#profile-location').value.trim() || null,
                    timezone: modal.querySelector('#profile-timezone').value.trim() || null,
                    social_links: socialLinks.length > 0 ? socialLinks : null,
                };

                const result = await PlexiAPI.updateMyProfile(data);
                if (result.error) {
                    errorEl.textContent = result.error.message;
                } else {
                    showToast('Profile updated!', 'success');
                    modal.classList.add('hidden');
                }
            });
        }

        // Load current profile data
        try {
            const profile = await PlexiAPI.getUserProfile(AppState.currentUser?.id);
            if (!profile.error && profile) {
                modal.querySelector('#profile-bio').value = profile.bio || '';
                modal.querySelector('#profile-status').value = profile.status || '';
                modal.querySelector('#profile-status-emoji').value = profile.status_emoji || '';
                modal.querySelector('#profile-pronouns').value = profile.pronouns || '';
                modal.querySelector('#profile-location').value = profile.location || '';
                modal.querySelector('#profile-timezone').value = profile.timezone || '';
                if (profile.social_links) {
                    profile.social_links.forEach(link => {
                        const field = modal.querySelector(`#profile-${link.platform}`);
                        if (field) field.value = link.url;
                    });
                }
            }
        } catch {}

        modal.classList.remove('hidden');
    },

    // ==================== Enhanced Reports ====================

    async showEnhancedReportModal(message = null, userId = null) {
        let modal = document.getElementById('enhanced-report-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'enhanced-report-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header">
                        <h2><i class="ph ph-flag"></i> Report Content</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <form id="enhanced-report-form">
                        <input type="hidden" id="report-message-id">
                        <input type="hidden" id="report-user-id">
                        <div class="form-group">
                            <label for="report-category">Category</label>
                            <select id="report-category" class="form-input">
                                <option value="harassment">Harassment</option>
                                <option value="spam">Spam</option>
                                <option value="hate_speech">Hate Speech</option>
                                <option value="nsfw">NSFW Content</option>
                                <option value="threats">Threats / Violence</option>
                                <option value="illegal">Illegal Content</option>
                                <option value="scam">Scam / Fraud</option>
                                <option value="other" selected>Other</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="report-priority">Priority</label>
                            <select id="report-priority" class="form-input">
                                <option value="low">Low</option>
                                <option value="medium" selected>Medium</option>
                                <option value="high">High</option>
                                <option value="critical">Critical</option>
                            </select>
                        </div>
                        <div class="form-group">
                            <label for="report-reason">Reason</label>
                            <textarea id="report-reason" class="form-input" rows="3" placeholder="Describe the issue..." required></textarea>
                        </div>
                        <div class="form-group">
                            <label for="report-evidence-urls">Evidence URLs (one per line, optional)</label>
                            <textarea id="report-evidence-urls" class="form-input" rows="2" placeholder="https://..."></textarea>
                        </div>
                        <div id="report-error" class="error-message"></div>
                        <div class="modal-actions">
                            <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                            <button type="submit" class="btn btn-danger">Submit Report</button>
                        </div>
                    </form>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

            modal.querySelector('#enhanced-report-form').addEventListener('submit', async (e) => {
                e.preventDefault();
                const errorEl = modal.querySelector('#report-error');
                errorEl.textContent = '';

                const reason = modal.querySelector('#report-reason').value.trim();
                if (!reason) { errorEl.textContent = 'Reason is required'; return; }

                const evidenceUrls = modal.querySelector('#report-evidence-urls').value.trim();
                const msgId = modal.querySelector('#report-message-id').value;
                const userId = modal.querySelector('#report-user-id').value;

                const data = {
                    category: modal.querySelector('#report-category').value,
                    priority: modal.querySelector('#report-priority').value,
                    reason,
                    evidence_urls: evidenceUrls || null,
                };

                if (msgId) {
                    data.message_id = msgId;
                    data.channel_id = String(AppState.currentChannel?.id || '');
                }
                if (userId) {
                    data.user_id = userId;
                }

                const result = await PlexiAPI.submitEnhancedReport(data);
                if (result.error) {
                    errorEl.textContent = result.error.message;
                } else {
                    showToast('Report submitted. Thank you!', 'success');
                    modal.classList.add('hidden');
                }
            });
        }

        // Pre-fill message/user context
        modal.querySelector('#report-message-id').value = message?.id || '';
        modal.querySelector('#report-user-id').value = userId || message?.author_id || '';
        modal.querySelector('#report-reason').value = '';
        modal.querySelector('#report-evidence-urls').value = '';

        modal.classList.remove('hidden');
    },

    // ==================== User Audit Logs ====================

    async showUserAuditLogsModal(serverId = null) {
        const result = await PlexiAPI.getUserAuditLogs(serverId);
        if (result.error) {
            showToast('Failed to load audit logs: ' + result.error.message, 'error');
            return;
        }

        const entries = result.entries || result || [];
        let modal = document.getElementById('user-audit-logs-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'user-audit-logs-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-large">
                    <div class="modal-header">
                        <h2><i class="ph ph-clipboard"></i> Your Audit Logs</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <div class="form-group">
                            <select id="audit-log-server-filter" class="form-input">
                                <option value="">All Servers</option>
                            </select>
                        </div>
                        <div id="user-audit-logs-list" class="feature-list"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));

            // Populate server filter
            const filter = modal.querySelector('#audit-log-server-filter');
            AppState.servers.forEach(s => {
                filter.innerHTML += `<option value="${s.id}">${escapeHtml(s.name)}</option>`;
            });

            filter.addEventListener('change', async () => {
                const sid = filter.value || null;
                const res = await PlexiAPI.getUserAuditLogs(sid);
                const filtered = res.entries || res || [];
                PlexiFeatures._renderAuditLogEntries(list, filtered);
            });
        }

        const list = modal.querySelector('#user-audit-logs-list');
        this._renderAuditLogEntries(list, entries);
        modal.classList.remove('hidden');
    },

    _renderAuditLogEntries(container, entries) {
        if (entries.length === 0) {
            container.innerHTML = '<div class="feature-empty">No audit log entries found.</div>';
            return;
        }

        const actionIcons = {
            server_create: '<i class="ph ph-buildings"></i>', server_update: '<i class="ph ph-pencil-simple"></i>', server_delete: '<i class="ph ph-trash"></i>',
            channel_create: '<i class="ph ph-pencil-simple"></i>', channel_update: '<i class="ph ph-pencil-simple"></i>', channel_delete: '<i class="ph ph-trash"></i>',
            role_create: '<i class="ph ph-shield"></i>', role_update: '<i class="ph ph-shield"></i>', role_delete: '<i class="ph ph-trash"></i>',
            member_join: '<i class="ph ph-user-plus"></i>', member_leave: '<i class="ph ph-sign-out"></i>', member_kick: '<i class="ph ph-user-minus"></i>', member_ban: '<i class="ph ph-prohibit"></i>',
            message_delete: '<i class="ph ph-trash"></i>', invite_create: '<i class="ph ph-link"></i>', invite_delete: '<i class="ph ph-link"></i>',
        };

        container.innerHTML = entries.map(entry => `
            <div class="feature-list-item">
                <div class="feature-item-icon">${actionIcons[entry.action_type] || '<i class="ph ph-clipboard"></i>'}</div>
                <div class="feature-item-content">
                    <div class="feature-item-title">${escapeHtml(entry.action_type || 'Action')}</div>
                    <div class="feature-item-meta">
                        ${entry.server_name ? escapeHtml(entry.server_name) + ' • ' : ''}
                        ${formatTimestamp(entry.created_at || entry.timestamp)}
                    </div>
                </div>
            </div>
        `).join('');
    },

    // ==================== Onboarding Presets ====================

    async showOnboardingPresets(serverId) {
        const result = await PlexiAPI.listOnboardingPresets();
        if (result.error) {
            showToast('Failed to load presets: ' + result.error.message, 'error');
            return;
        }

        const presets = result.presets || result || [];
        let modal = document.getElementById('onboarding-presets-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'onboarding-presets-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content modal-large">
                    <div class="modal-header">
                        <h2><i class="ph ph-target"></i> Onboarding Presets</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <p class="settings-description">Choose a preset to quickly set up your server with recommended onboarding steps.</p>
                        <div id="onboarding-presets-grid" class="feature-presets-grid"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
        }

        const presetIcons = {
            community: '<i class="ph ph-users"></i>', gaming: '<i class="ph ph-game-controller"></i>', education: '<i class="ph ph-book-open"></i>',
            business: '<i class="ph ph-briefcase"></i>', open_source: '<i class="ph ph-code"></i>',
        };

        const grid = modal.querySelector('#onboarding-presets-grid');
        grid.innerHTML = presets.map(preset => `
            <div class="feature-preset-card" data-preset="${escapeAttribute(preset.key || preset)}">
                <div class="feature-preset-icon">${presetIcons[preset.key || preset] || '<i class="ph ph-target"></i>'}</div>
                <div class="feature-preset-name">${escapeHtml(preset.name || preset.key || preset)}</div>
                <div class="feature-preset-desc">${escapeHtml(preset.description || 'Quick setup for your server')}</div>
                <button class="btn btn-primary btn-sm feature-apply-preset-btn" data-preset="${escapeAttribute(preset.key || preset)}">Apply</button>
            </div>
        `).join('');

        grid.querySelectorAll('.feature-apply-preset-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const presetKey = btn.dataset.preset;
                if (!confirm(`Apply the "${presetKey}" preset? This will set up onboarding steps for your server.`)) return;

                const result = await PlexiAPI.applyOnboardingPreset(serverId, presetKey);
                if (result.error) {
                    showToast('Failed: ' + result.error.message, 'error');
                } else {
                    showToast('Preset applied!', 'success');
                    modal.classList.add('hidden');
                }
            });
        });

        modal.classList.remove('hidden');
    },

    // ==================== Thread Slowmode ====================

    async showThreadSlowmodeDialog(channelOrThreadId) {
        // Detect context: if called from channel context menu, use channel slowmode API;
        // if called from a thread context, use thread slowmode API.
        const isChannel = AppState.currentServer && AppState.channels[AppState.currentServer.id]?.some(
            c => String(c.id) === String(channelOrThreadId)
        );

        let currentMs = 0;
        if (isChannel) {
            const current = await PlexiAPI.getChannelSlowmode(channelOrThreadId);
            currentMs = current?.slowmode_seconds ? current.slowmode_seconds * 1000 : 0;
        } else {
            const current = await PlexiAPI.getThreadSlowmode(channelOrThreadId);
            currentMs = current?.slowmode?.interval_ms || 0;
        }

        const intervals = [
            { label: 'Off', ms: 0 },
            { label: '5 seconds', ms: 5000 },
            { label: '10 seconds', ms: 10000 },
            { label: '30 seconds', ms: 30000 },
            { label: '1 minute', ms: 60000 },
            { label: '5 minutes', ms: 300000 },
            { label: '15 minutes', ms: 900000 },
            { label: '1 hour', ms: 3600000 },
        ];

        const items = intervals.map(i => ({
            label: i.label,
            icon: i.ms === currentMs ? 'check' : undefined,
            action: `slowmode_${i.ms}`,
            handler: async () => {
                let result;
                if (isChannel) {
                    result = await PlexiAPI.setChannelSlowmode(channelOrThreadId, Math.floor(i.ms / 1000));
                } else {
                    result = await PlexiAPI.setThreadSlowmode(channelOrThreadId, i.ms);
                }
                if (result.error) {
                    if (typeof showToast === 'function') showToast('Failed: ' + result.error.message, 'error');
                } else {
                    if (typeof showToast === 'function') showToast(`Slowmode set to ${i.label}`, 'success');
                }
            }
        }));

        if (typeof ContextMenu !== 'undefined') {
            ContextMenu.show(window.innerWidth / 2 - 100, window.innerHeight / 2 - 100, items);
        }
    },

    // ==================== Push Notifications Setup ====================

    async registerPushNotifications() {
        if (!('Notification' in window)) {
            showToast('Browser does not support push notifications', 'error');
            return;
        }

        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            showToast('Notification permission denied', 'error');
            return;
        }

        // Check for service worker / push manager
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            showToast('Push notifications not supported in this browser', 'error');
            return;
        }

        try {
            const registration = await navigator.serviceWorker.ready;
            const subscription = await registration.pushManager.getSubscription();

            if (!subscription) {
                // We'd need the VAPID key from server - for now just register a placeholder
                showToast('Push notifications enabled! Token will be registered on next message.', 'success');
                // In production: const sub = await registration.pushManager.subscribe({ applicationServerKey: vapidKey, userVisibleOnly: true });
                // Then: await PlexiAPI.registerPushToken(sub.endpoint, 'web');
            } else {
                await PlexiAPI.registerPushToken(subscription.endpoint, 'web');
                showToast('Push token registered!', 'success');
            }
        } catch (err) {
            console.warn('Push registration failed:', err);
            showToast('Failed to register push notifications', 'error');
        }
    },

    // ==================== Save Last Chat on Channel Switch ====================

    async saveCurrentLastChat() {
        if (!AppState.currentChannel) return;

        const channelId = AppState.currentChannel.id;
        const lastMsgId = AppState.messages[channelId]?.slice(-1)?.[0]?.id;

        try {
            await PlexiAPI.saveLastChat(channelId, lastMsgId || null, null);
        } catch {
            // Silent - best effort
        }
    },

    // ==================== Integration: Add feature items to message context menu ====================

    getMessageContextMenuItems(message) {
        const items = [
            { label: 'Bookmark', action: 'bookmark', icon: 'bookmark', handler: () => this.addBookmarkFromMessage(message) },
            { label: 'Forward', action: 'forward', icon: 'share', handler: () => this.showForwardModal(message) },
            { separator: true },
            { label: 'Report', action: 'report-enhanced', icon: 'flag', handler: () => this.showEnhancedReportModal(message) },
        ];
        return items;
    },

    // ==================== Integration: Add feature items to server settings ====================

    // ==================== Push Notification Settings ====================

    async showPushSettingsModal() {
        let modal = document.getElementById('push-settings-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'push-settings-modal';
            modal.className = 'modal';
            modal.innerHTML = `
                <div class="modal-overlay"></div>
                <div class="modal-content">
                    <div class="modal-header">
                        <h2><i class="ph ph-bell"></i> Push Notifications</h2>
                        <button class="icon-btn" data-close>&times;</button>
                    </div>
                    <div class="modal-body">
                        <div id="push-settings-loading">${renderLoadingBlock('Loading settings...')}</div>
                        <div id="push-settings-content" class="hidden"></div>
                    </div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.querySelector('.modal-overlay').addEventListener('click', () => modal.classList.add('hidden'));
            modal.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => modal.classList.add('hidden')));
        }

        modal.classList.remove('hidden');
        const loadingEl = modal.querySelector('#push-settings-loading');
        const contentEl = modal.querySelector('#push-settings-content');
        loadingEl.classList.remove('hidden');
        contentEl.classList.add('hidden');

        // Check Notification API support
        const supported = 'Notification' in window;
        let permission = 'default';
        if (supported) permission = Notification.permission;

        loadingEl.classList.add('hidden');
        contentEl.classList.remove('hidden');

        contentEl.innerHTML = `
            <div class="form-group">
                <label>Browser Notifications</label>
                <p class="settings-description">
                    ${supported
                        ? `Current status: <strong>${permission}</strong>. ${permission === 'default' ? 'Click below to request permission.' : permission === 'granted' ? 'Notifications are enabled.' : 'Notifications are blocked. Please enable in browser settings.'}`
                        : 'Your browser does not support push notifications.'}
                </p>
                ${supported && permission === 'default' ? '<button class="btn btn-primary" id="request-push-perm-btn">Enable Notifications</button>' : ''}
                ${supported && permission === 'granted' ? '<button class="btn btn-secondary" id="disable-push-btn">Disable Push Notifications</button>' : ''}
            </div>
<div class="form-group">
                        <label>Registered Devices</label>
                        <div id="push-devices-list">${renderLoadingBlock('Loading devices...')}</div>
                    </div>
        `;

        // Wire buttons
        const requestBtn = contentEl.querySelector('#request-push-perm-btn');
        if (requestBtn) {
            requestBtn.addEventListener('click', async () => {
                requestBtn.disabled = true;
                requestBtn.dataset.originalText = 'Enable Notifications';
             requestBtn.innerHTML = renderSpinner('xs') + ' Requesting...';
                try {
                    const perm = await Notification.requestPermission();
                    if (perm === 'granted') {
                        if (typeof showToast === 'function') showToast('Notifications enabled!', 'success');
                        this.showPushSettingsModal();
                    } else {
                        requestBtn.disabled = false;
                        requestBtn.innerHTML = 'Enable Notifications';
                        if (typeof showToast === 'function') showToast('Permission denied', 'error');
                    }
                } catch {
                    if (typeof showToast === 'function') showToast('Failed to request permission', 'error');
                }
            });
        }

        const disableBtn = contentEl.querySelector('#disable-push-btn');
        if (disableBtn) {
            disableBtn.addEventListener('click', async () => {
                disableBtn.disabled = true;
                disableBtn.textContent = 'Disabling...';
                try {
                    // Unregister current token if we have one
                    const token = localStorage.getItem('plexi_push_token');
                    if (token) {
                        await PlexiAPI.unregisterPushToken(token);
                        localStorage.removeItem('plexi_push_token');
                    }
                    if (typeof showToast === 'function') showToast('Push notifications disabled', 'success');
                    this.showPushSettingsModal();
                } catch {
                    if (typeof showToast === 'function') showToast('Failed to disable', 'error');
                }
            });
        }

        // Load registered devices
        const devicesEl = contentEl.querySelector('#push-devices-list');
        try {
            try {
                const result = await PlexiAPI.listPushTokens();
                const tokens = (result && result.tokens) || [];
                if (tokens.length === 0) {
                    devicesEl.innerHTML = '<p class="settings-description">No devices registered.</p>';
                } else {
                    devicesEl.innerHTML = tokens.map((t, i) => `
                        <div class="feature-list-item">
                            <span>${escapeHtml(t.device_name || t.platform || 'Device ' + (i + 1))}</span>
                            <button class="btn btn-secondary btn-sm unregister-device-btn" data-token="${escapeHtml(t.token)}">Remove</button>
                        </div>
                    `).join('');
                    devicesEl.querySelectorAll('.unregister-device-btn').forEach(btn => {
                        btn.addEventListener('click', async () => {
                            btn.disabled = true;
                            try {
                                await PlexiAPI.unregisterPushToken(btn.dataset.token);
                                if (typeof showToast === 'function') showToast('Device removed', 'success');
                                this.showPushSettingsModal();
                            } catch {
                                if (typeof showToast === 'function') showToast('Failed to remove device', 'error');
                            }
                        });
                    });
                }
            } catch {
                devicesEl.innerHTML = '<p class="settings-description">Error loading devices.</p>';
            }
        } catch {
            devicesEl.innerHTML = '<p class="settings-description">Error loading devices.</p>';
        }
    },

    // ==================== Voice Recorder ====================

    async showVoiceRecorder() {
        // Toggle: if already recording, send the recording instead of discarding
        if (this._voiceMediaRecorder?.state === 'recording') {
            await this._stopVoiceRecording(false);
            this._sendVoiceRecording().catch(err => console.warn('Voice send failed:', err));
            return;
        }

        let recorder = document.getElementById('voice-recorder-panel');
        if (!recorder) {
            recorder = document.createElement('div');
            recorder.id = 'voice-recorder-panel';
            recorder.className = 'voice-recorder-panel';
            recorder.innerHTML = `
                <div class="voice-recorder-inner">
                    <div class="voice-recorder-status">
                        <span class="voice-rec-dot"></span>
                        <span id="voice-rec-timer">0:00</span>
                    </div>
                    <div class="voice-recorder-actions">
                        <button class="btn btn-danger btn-sm" id="voice-rec-cancel-btn">Cancel</button>
                        <button class="btn btn-primary btn-sm" id="voice-rec-send-btn" disabled>Send</button>
                    </div>
                </div>
            `;
            document.getElementById('message-input-container')?.appendChild(recorder);

            recorder.querySelector('#voice-rec-cancel-btn').addEventListener('click', async () => {
                await this._stopVoiceRecording(true);
            });
            recorder.querySelector('#voice-rec-send-btn').addEventListener('click', async () => {
                await this._stopVoiceRecording(false);
                this._sendVoiceRecording().catch(err => console.warn('Voice send failed:', err));
            });
        }

        recorder.classList.remove('hidden');
        // Initialize start time before getUserMedia so it's always defined
        this._voiceStartTime = Date.now();
        this._voiceChunks = [];

        // Start recording
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            this._voiceMediaRecorder = new MediaRecorder(stream);

            this._voiceMediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0) this._voiceChunks.push(e.data);
            };

            this._voiceMediaRecorder.onstop = () => {
                stream.getTracks().forEach(t => t.stop());
            };

            this._voiceMediaRecorder.start();

            // Timer
            const timerEl = recorder.querySelector('#voice-rec-timer');
            const sendBtn = recorder.querySelector('#voice-rec-send-btn');
            sendBtn.disabled = false;
            this._voiceTimerInterval = setInterval(() => {
                const elapsed = Math.floor((Date.now() - this._voiceStartTime) / 1000);
                const min = Math.floor(elapsed / 60);
                const sec = elapsed % 60;
                timerEl.textContent = `${min}:${sec.toString().padStart(2, '0')}`;
            }, 1000);

        } catch {
            if (typeof showToast === 'function') showToast('Microphone access denied', 'error');
            recorder.classList.add('hidden');
            this._voiceStartTime = null;
        }
    },

    _stopVoiceRecording(cancel = false) {
        if (this._voiceTimerInterval) clearInterval(this._voiceTimerInterval);
        this._voiceTimerInterval = null;

        const panel = document.getElementById('voice-recorder-panel');
        if (panel) panel.classList.add('hidden');

        if (cancel) {
            this._voiceChunks = [];
        }

        // Return a Promise that resolves when MediaRecorder finishes processing all chunks
        return new Promise(resolve => {
            if (this._voiceMediaRecorder && this._voiceMediaRecorder.state !== 'inactive') {
                const recorder = this._voiceMediaRecorder;
                recorder.onstop = () => {
                    // Stop all audio tracks
                    recorder.stream.getTracks().forEach(t => t.stop());
                    resolve();
                };
                recorder.stop();
            } else {
                resolve();
            }
        });
    },

    async _sendVoiceRecording() {
        if (!this._voiceChunks || this._voiceChunks.length === 0) return;

        const blob = new Blob(this._voiceChunks, { type: 'audio/webm' });
        const durationMs = this._voiceStartTime ? Date.now() - this._voiceStartTime : 0;

        const conversationId = AppState?.currentChannel?.id;
        if (!conversationId) {
            if (typeof showToast === 'function') showToast('No channel selected', 'error');
            return;
        }

        // Check size limit (5MB base64 ≈ 3.75MB raw audio)
        const MAX_AUDIO_BYTES = 3.75 * 1024 * 1024;
        if (blob.size > MAX_AUDIO_BYTES) {
            if (typeof showToast === 'function') showToast('Voice message too long (max ~2 minutes). Please re-record.', 'error');
            return;
        }

        try {
            // Base64-encode the audio and send via JSON endpoint (backend expects JSON, not multipart)
            // NOTE: Server must be configured to accept request bodies up to ~5MB for voice messages
            // (e.g., Starlette max_body_size middleware). Default ~1MB limit may cause 413 errors.
            // Use chunked encoding to avoid call stack overflow on large files
            const arrayBuffer = await blob.arrayBuffer();
            const bytes = new Uint8Array(arrayBuffer);
            let binary = '';
            const chunkSize = 8192;
            for (let i = 0; i < bytes.length; i += chunkSize) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
            }
            const base64Audio = btoa(binary);
            const result = await PlexiAPI.sendVoiceMessage(
                conversationId,
                durationMs,
                `voice_${Date.now()}.webm`,
                'audio/webm',
                blob.size,
                `data:audio/webm;base64,${base64Audio}`
            );
            if (result.error) {
                if (typeof showToast === 'function') showToast('Failed to send voice message: ' + result.error.message, 'error');
            } else {
                if (typeof showToast === 'function') showToast('Voice message sent!', 'success');
            }
        } catch {
            if (typeof showToast === 'function') showToast('Failed to send voice message', 'error');
        } finally {
            this._voiceChunks = [];
        }
    },

    getServerSettingsTabItems(serverId) {
        return [
            { label: 'Onboarding', action: 'onboarding', icon: 'sliders-horizontal', handler: () => this.showOnboardingPresets(serverId) },
            { label: 'My Audit Logs', action: 'user-audit-logs', icon: 'list-checks', handler: () => this.showUserAuditLogsModal(serverId) },
        ];
    }
};

window.PlexiFeatures = PlexiFeatures;

// ==================== Profile bar: voice controls + tools menu ====================
function wireVoiceControls() {
    const micBtn = document.getElementById('mic-btn');
    const deafenBtn = document.getElementById('deafen-btn');
    const toolsBtn = document.getElementById('tools-btn');
    const toolsMenu = document.getElementById('user-tools-menu');

    const refreshVoiceUI = () => {
        const vm = window.VoiceManager;
        if (micBtn && vm) {
            const muted = !!vm.isMuted;
            micBtn.classList.toggle('active', muted);
            const icon = micBtn.querySelector('i');
            if (icon) icon.className = muted ? 'ph ph-microphone-slash' : 'ph ph-microphone';
            micBtn.title = muted ? 'Unmute microphone' : 'Mute microphone';
        }
        if (deafenBtn && vm) {
            const deaf = !!vm.isDeafened;
            deafenBtn.classList.toggle('active', deaf);
            const icon = deafenBtn.querySelector('i');
            if (icon) icon.className = deaf ? 'ph ph-ear-slash' : 'ph ph-headphones';
            deafenBtn.title = deaf ? 'Undeafen' : 'Deafen';
        }
    };

    if (micBtn) {
        micBtn.addEventListener('click', () => {
            const vm = window.VoiceManager;
            if (vm && typeof vm.toggleMute === 'function') vm.toggleMute();
            refreshVoiceUI();
        });
    }
    if (deafenBtn) {
        deafenBtn.addEventListener('click', () => {
            const vm = window.VoiceManager;
            if (vm && typeof vm.toggleDeafen === 'function') vm.toggleDeafen();
            refreshVoiceUI();
        });
    }

    if (toolsBtn && toolsMenu) {
        toolsBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = !toolsMenu.classList.contains('hidden');
            if (open) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            } else {
                toolsMenu.classList.remove('hidden');
                toolsBtn.setAttribute('aria-expanded', 'true');
            }
        });
        toolsMenu.addEventListener('click', (e) => {
            if (e.target.closest('.user-tools-item')) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            }
        });
        document.addEventListener('click', (e) => {
            if (!toolsMenu.contains(e.target) && e.target !== toolsBtn && !toolsBtn.contains(e.target)) {
                toolsMenu.classList.add('hidden');
                toolsBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }

    window.addEventListener('voice-state-changed', refreshVoiceUI);
    refreshVoiceUI();
}

// ==================== Auto-init on DOMContentLoaded ====================
document.addEventListener('DOMContentLoaded', () => {
    // Wire user panel feature buttons (CSP-safe: no inline onclick)
    const bookmarksBtn = document.getElementById('bookmarks-btn');
    if (bookmarksBtn) bookmarksBtn.addEventListener('click', () => PlexiFeatures.showBookmarksModal());

    const scheduledBtn = document.getElementById('scheduled-btn');
    if (scheduledBtn) scheduledBtn.addEventListener('click', () => PlexiFeatures.showScheduledMessagesModal());

    const userAuditBtn = document.getElementById('user-audit-btn');
    if (userAuditBtn) userAuditBtn.addEventListener('click', () => PlexiFeatures.showUserAuditLogsModal());

    const pushSettingsBtn = document.getElementById('push-settings-btn');
    if (pushSettingsBtn) pushSettingsBtn.addEventListener('click', () => PlexiFeatures.showPushSettingsModal());

    const voiceMsgBtn = document.getElementById('voice-msg-btn');
    if (voiceMsgBtn) voiceMsgBtn.addEventListener('click', () => PlexiFeatures.showVoiceRecorder());

    wireVoiceControls();

    // Wire profile editing to avatar double-click (single-click is for status)
    const userAvatar = document.getElementById('user-avatar');
    if (userAvatar) userAvatar.addEventListener('dblclick', (e) => {
        e.preventDefault();
        PlexiFeatures.showEditProfileModal();
    });

    // Extend the existing showMessageContextMenu with feature items
    // We use a hook pattern: intercept and add items before the original shows the menu
    const _origShowMessageContextMenu = window.showMessageContextMenu;
    if (typeof _origShowMessageContextMenu === 'function') {
        // Store feature items generator so the original function can call it if it wants
        window._plexiFeatureContextMenuItems = PlexiFeatures.getMessageContextMenuItems.bind(PlexiFeatures);
    }
    // Override: if no original exists, create our own complete context menu
    if (typeof window.showMessageContextMenu !== 'function') {
        window.showMessageContextMenu = function(e, message) {
            e.preventDefault();
            const featureItems = PlexiFeatures.getMessageContextMenuItems(message);
            const standardItems = [
                { label: 'Reply', action: 'reply', icon: 'arrow-bend-up-left', handler: () => { if (typeof setReplyTo === 'function') setReplyTo(message); }},
                { label: 'Copy Text', action: 'copy', icon: 'copy', handler: () => {
                    navigator.clipboard.writeText(message.content || '');
                    if (typeof showToast === 'function') showToast('Copied to clipboard', 'success');
                }},
                { separator: true },
            ];
            const allItems = [...standardItems, ...featureItems];
            if (typeof ContextMenu !== 'undefined') {
                ContextMenu.show(
                    Math.min(e.clientX, window.innerWidth - 200),
                    Math.min(e.clientY, window.innerHeight - 300),
                    allItems
                );
            }
        };
    }

    // Expose slowmode dialog for channel context menu integration
    // The existing showChannelContextMenu in servers.js creates its own items,
    // so we expose the slowmode dialog for manual wiring if needed.
    window.showSlowmodeDialog = (channelId) => PlexiFeatures.showThreadSlowmodeDialog(channelId)

    // Save last chat on channel switch (hook into selectChannel)
    const _origSelectChannel = window.selectChannel;
    if (typeof _origSelectChannel === 'function') {
        window.selectChannel = async function(channelId) {
            // Save last chat before switching (best-effort, don't block)
            if (AppState.currentChannel) {
                PlexiFeatures.saveCurrentLastChat().catch(err => console.warn('Failed to save last chat:', err));
            }
            return _origSelectChannel(channelId);
        };
    }
});

// ==================== Add keyboard shortcuts for features ====================
document.addEventListener('keydown', (e) => {
    // Ctrl+Shift+B for bookmarks
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'B') {
        e.preventDefault();
        PlexiFeatures.showBookmarksModal();
    }
    // Ctrl+Shift+S for scheduled messages
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'S') {
        e.preventDefault();
        PlexiFeatures.showScheduledMessagesModal();
    }
    // Ctrl+Shift+P for edit profile
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'P') {
        e.preventDefault();
        PlexiFeatures.showEditProfileModal();
    }
});
