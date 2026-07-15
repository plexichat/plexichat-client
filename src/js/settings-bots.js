/**
 * Plexichat Settings - Applications & Bot Profile Management
 */

(function() {
    'use strict';

    let currentAppId = null;

    async function loadApplications() {
        const list = document.getElementById('applications-list');
        if (!list) return;
        list.innerHTML = renderLoadingBlock('Loading applications...');

        try {
            const result = await PlexiAPI.getMyApplications();
            if (result && !result.error) {
                const apps = Array.isArray(result) ? result : [];
                if (apps.length === 0) {
                    list.innerHTML = '<div class="empty-state"><p>No applications yet. Create one to get started!</p></div>';
                } else {
                    list.innerHTML = apps.map(function(app) {
                        return '<div class="application-card" data-app-id="' + String(app.id) + '">' +
                            '<div class="application-icon">' + (app.icon_emoji || '<i class="ph ph-robot"></i>') + '</div>' +
                            '<div class="application-info">' +
                                '<div class="application-name">' + escapeHtml(app.name || 'Unnamed') + '</div>' +
                                (app.description ? '<div class="application-description">' + escapeHtml(app.description) + '</div>' : '') +
                                '<div class="application-meta">' +
                                    '<span>Bot: ' + (app.bot ? 'Yes' : 'No') + '</span>' +
                                    '<span>ID: ' + String(app.id).slice(-8) + '</span>' +
                                '</div>' +
                            '</div>' +
                            '<div class="application-actions">' +
                                '<button class="btn btn-small btn-secondary edit-app-btn" type="button">Edit</button>' +
                                (app.bot ? '<button class="btn btn-small btn-secondary show-token-btn" type="button">Token</button>' : '') +
                                '<button class="btn btn-small btn-danger delete-app-btn" type="button">Delete</button>' +
                            '</div>' +
                        '</div>';
                    }).join('');

                    // Attach event listeners
                    list.querySelectorAll('.edit-app-btn').forEach(function(btn) {
                        btn.addEventListener('click', function() {
                            var card = btn.closest('.application-card');
                            editApplication(card.dataset.appId);
                        });
                    });

                    list.querySelectorAll('.show-token-btn').forEach(function(btn) {
                        btn.addEventListener('click', function() {
                            var card = btn.closest('.application-card');
                            showBotToken(card.dataset.appId);
                        });
                    });

                    list.querySelectorAll('.delete-app-btn').forEach(function(btn) {
                        btn.addEventListener('click', function() {
                            var card = btn.closest('.application-card');
                            deleteApplication(card.dataset.appId);
                        });
                    });
                }
            } else {
                list.innerHTML = '<div class="error">Failed to load applications</div>';
            }
        } catch (err) {
            list.innerHTML = '<div class="error">Failed to load applications: ' + escapeHtml(err.message || 'Unknown error') + '</div>';
        }
    }

    function showAppForm(app) {
        var container = document.getElementById('app-form-container');
        var title = document.getElementById('app-form-title');
        var nameInput = document.getElementById('app-name');
        var descInput = document.getElementById('app-description');
        var iconInput = document.getElementById('app-icon-emoji');
        var error = document.getElementById('app-form-error');

        if (app) {
            title.textContent = 'Edit Application';
            nameInput.value = app.name || '';
            descInput.value = app.description || '';
            iconInput.value = app.icon_emoji || '';
            document.getElementById('cap-public-bot').checked = app.bot_public !== false;
            document.getElementById('cap-message-read').checked = app.capabilities ? app.capabilities.message_read : false;
            document.getElementById('cap-slash-commands').checked = app.capabilities ? app.capabilities.slash_commands !== false : true;
            document.getElementById('cap-interaction-components').checked = app.capabilities ? app.capabilities.interaction_components !== false : true;
        } else {
            title.textContent = 'Create Application';
            nameInput.value = '';
            descInput.value = '';
            iconInput.value = '';
            document.getElementById('cap-public-bot').checked = true;
            document.getElementById('cap-message-read').checked = false;
            document.getElementById('cap-slash-commands').checked = true;
            document.getElementById('cap-interaction-components').checked = true;
        }

        error.textContent = '';
        container.classList.remove('hidden');
    }

    async function editApplication(appId) {
        currentAppId = appId;
        try {
            var result = await PlexiAPI.getApplication(appId);
            if (result && !result.error) {
                showAppForm(result);
            } else {
                showToast('Failed to load application', 'error');
            }
        } catch {
            showToast('Failed to load application', 'error');
        }
    }

    async function deleteApplication(appId) {
        if (!confirm('Are you sure you want to delete this application? This action cannot be undone.')) return;
        try {
            var result = await PlexiAPI.deleteApplication(appId);
            if (result && !result.error) {
                showToast('Application deleted', 'success');
                loadApplications();
            } else {
                showToast('Failed to delete application', 'error');
            }
        } catch {
            showToast('Failed to delete application', 'error');
        }
    }

    async function showBotToken(appId) {
        var container = document.getElementById('app-token-container');
        var tokenDisplay = document.getElementById('bot-token-value');
        tokenDisplay.innerHTML = renderInlineLoading('Loading...');
        container.classList.remove('hidden');

        try {
            var result = await PlexiAPI.getBotToken(appId);
            if (result && !result.error) {
                tokenDisplay.textContent = '••••••••••••••••';
                tokenDisplay.dataset.token = result.token || '';
            } else {
                tokenDisplay.textContent = 'Failed to load token';
            }
        } catch {
            tokenDisplay.textContent = 'Failed to load token';
        }
    }

    function setupApplicationHandlers() {
        document.getElementById('create-app-btn')?.addEventListener('click', function() {
            currentAppId = null;
            showAppForm(null);
        });

        document.getElementById('cancel-app-btn')?.addEventListener('click', function() {
            document.getElementById('app-form-container').classList.add('hidden');
            currentAppId = null;
        });

        document.getElementById('app-form')?.addEventListener('submit', async function(e) {
            e.preventDefault();
            var error = document.getElementById('app-form-error');
            var nameInput = document.getElementById('app-name');
            var name = nameInput.value.trim();

            if (!name) {
                error.textContent = 'Application name is required';
                return;
            }

            var data = {
                name: name,
                description: document.getElementById('app-description').value.trim(),
                icon_emoji: document.getElementById('app-icon-emoji').value.trim(),
                bot_public: document.getElementById('cap-public-bot').checked,
                capabilities: {
                    message_read: document.getElementById('cap-message-read').checked,
                    slash_commands: document.getElementById('cap-slash-commands').checked,
                    interaction_components: document.getElementById('cap-interaction-components').checked
                }
            };

            var btn = document.getElementById('save-app-btn');
            btn.disabled = true;
            btn.dataset.originalText = 'Save';
            btn.innerHTML = renderSpinner('sm') + ' Saving...';
            error.textContent = '';

            try {
                var result;
                if (currentAppId) {
                    result = await PlexiAPI.updateApplication(currentAppId, data);
                } else {
                    result = await PlexiAPI.createApplication(data);
                }

                if (result && !result.error) {
                    showToast(currentAppId ? 'Application updated' : 'Application created', 'success');
                    document.getElementById('app-form-container').classList.add('hidden');
                    currentAppId = null;
                    loadApplications();
                } else {
                    error.textContent = result?.error?.message || 'Failed to save application';
                }
            } catch {
                error.textContent = 'Failed to save application';
            } finally {
                btn.disabled = false;
                btn.innerHTML = btn.dataset.originalText || 'Save';
            }
        });

        // Token handlers
        document.getElementById('copy-token-btn')?.addEventListener('click', function() {
            var tokenDisplay = document.getElementById('bot-token-value');
            var token = tokenDisplay.dataset.token;
            if (token) {
                navigator.clipboard.writeText(token).then(function() {
                    showToast('Token copied to clipboard', 'success');
                }).catch(function() {
                    showToast('Failed to copy token', 'error');
                });
            }
        });

        document.getElementById('reveal-token-btn')?.addEventListener('click', function() {
            var tokenDisplay = document.getElementById('bot-token-value');
            if (tokenDisplay.dataset.revealed === 'true') {
                tokenDisplay.textContent = '••••••••••••••••';
                tokenDisplay.dataset.revealed = 'false';
            } else {
                tokenDisplay.textContent = tokenDisplay.dataset.token || 'No token';
                tokenDisplay.dataset.revealed = 'true';
            }
        });

        document.getElementById('regenerate-token-btn')?.addEventListener('click', async function() {
            if (!confirm('Regenerate bot token? The old token will stop working immediately.')) return;
            try {
                var result = await PlexiAPI.regenerateBotToken(currentAppId);
                if (result && !result.error) {
                    var tokenDisplay = document.getElementById('bot-token-value');
                    tokenDisplay.dataset.token = result.secret || result.token || '';
                    tokenDisplay.textContent = result.secret || result.token || 'Token regenerated';
                    tokenDisplay.dataset.revealed = 'true';
                    showToast('Token regenerated', 'success');
                } else {
                    showToast('Failed to regenerate token', 'error');
                }
            } catch {
                showToast('Failed to regenerate token', 'error');
            }
        });
    }

    // Initialize on DOM ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            setupApplicationHandlers();
            // Load applications when the applications section becomes active
            var observer = new MutationObserver(function() {
                var section = document.getElementById('applications-section');
                if (section && section.classList.contains('active')) {
                    loadApplications();
                }
            });
            var sections = document.querySelectorAll('.settings-section');
            sections.forEach(function(s) {
                observer.observe(s, { attributes: true, attributeFilter: ['class'] });
            });
        });
    } else {
        setupApplicationHandlers();
    }

    // Expose loadApplications globally for settings.js init
    window.loadApplications = loadApplications;
})();
