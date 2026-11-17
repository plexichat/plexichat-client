/**
 * Settings Module - Applications/Bot Management
 * @module settings/applications
 */

import { settingsEscapeHtml, settingsEscapeAttribute } from '../utils.js';
import { PlexiAPI } from '../../api.js';

let currentAppId = null;

// Tracks which application's token panel is open so the Regenerate Token
// button targets the right application even without a prior edit.
let tokenAppId = null;

/**
 * Loads applications from the API
 * @async
 * @function
 * @export
 * @name loadApplications
 */
export async function loadApplications() {
    const list = document.getElementById('applications-list');
    if (!list) return;
    list.innerHTML = window.renderInlineLoading('Loading applications...');

    try {
        const result = await PlexiAPI.getMyApplications();
        if (result && !result.error) {
            const apps = Array.isArray(result) ? result : [];
            if (apps.length === 0) {
                list.innerHTML = '<div class="empty-state"><p>No applications yet. Create one to get started!</p></div>';
            } else {
                list.innerHTML = apps.map(function(app) {
                    // `icon_emoji` is a free-form, user-editable field (see the
                    // create/edit form below) served back by the API. Interpolating
                    // it raw into innerHTML is a stored-XSS sink: a value such as
                    // `<img src=x onerror=...>` became live markup. Escape the
                    // field as text and keep only the hardcoded robot glyph as
                    // trusted markup. `id` lands in an attribute, so it goes
                    // through the attribute escaper rather than String().
                    var icon = app.icon_emoji
                        ? settingsEscapeHtml(app.icon_emoji)
                        : '<i class="ph ph-robot"></i>';
                    return '<div class="application-card" data-app-id="' + settingsEscapeAttribute(app.id) + '">' +
                        '<div class="application-icon">' + icon + '</div>' +
                        '<div class="application-info">' +
                            '<div class="application-name">' + settingsEscapeHtml(app.name || 'Unnamed') + '</div>' +
                            (app.description ? '<div class="application-description">' + settingsEscapeHtml(app.description) + '</div>' : '') +
                            '<div class="application-meta">' +
                                '<span>Bot: ' + (app.bot ? 'Yes' : 'No') + '</span>' +
                                '<span>ID: ' + settingsEscapeHtml(String(app.id).slice(-8)) + '</span>' +
                            '</div>' +
                        '</div>' +
                        '<div class="application-actions">' +
                            '<button class="btn btn-small btn-secondary edit-app-btn" type="button">Edit</button>' +
                            (app.bot ? '<button class="btn btn-small btn-secondary show-token-btn" type="button">Token</button>' : '') +
                            '<button class="btn btn-small btn-danger delete-app-btn" type="button">Delete</button>' +
                        '</div>' +
                    '</div>';
                }).join('');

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
        list.innerHTML = '<div class="error">Failed to load applications: ' + settingsEscapeHtml(err.message || 'Unknown error') + '</div>';
    }
}

/**
 * Shows the application form
 * @param {Object|null} app - Application object or null for new
 * @function
 * @export
 * @name showAppForm
 */
export function showAppForm(app) {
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

/**
 * Edits an application
 * @async
 * @function
 * @export
 * @name editApplication
 */
export async function editApplication(appId) {
    currentAppId = appId;
    try {
        var result = await PlexiAPI.getApplication(appId);
        if (result && !result.error) {
            showAppForm(result);
        } else {
            window.showToast('Failed to load application', 'error');
        }
    } catch {
        window.showToast('Failed to load application', 'error');
    }
}

/**
 * Deletes an application
 * @async
 * @function
 * @export
 * @name deleteApplication
 */
export async function deleteApplication(appId) {
    if (!confirm('Are you sure you want to delete this application? This action cannot be undone.')) return;
    try {
        var result = await PlexiAPI.deleteApplication(appId);
        if (result && !result.error) {
            if (tokenAppId === String(appId)) tokenAppId = null;
            window.showToast('Application deleted', 'success');
            loadApplications();
        } else {
            window.showToast('Failed to delete application', 'error');
        }
    } catch {
        window.showToast('Failed to delete application', 'error');
    }
}

/**
 * Shows the bot token
 * @async
 * @function
 * @export
 * @name showBotToken
 */
export async function showBotToken(appId) {
    var container = document.getElementById('app-token-container');
    var tokenDisplay = document.getElementById('bot-token-value');
    tokenAppId = String(appId);
    tokenDisplay.innerHTML = window.renderInlineLoading('Loading...');
    container.classList.remove('hidden');

    try {
        var result = await PlexiAPI.getBotToken(appId);
        if (result && !result.error && result.token) {
            tokenDisplay.textContent = '••••••••••••••••';
            tokenDisplay.dataset.token = result.token || '';
        } else if (result?.error?.code === 400) {
            // Bot already exists: tokens are shown exactly once at creation
            // and cannot be retrieved again. Show state instead of failure.
            delete tokenDisplay.dataset.token;
            delete tokenDisplay.dataset.revealed;
            tokenDisplay.textContent = 'Token was shown only when the bot was created. Use Regenerate Token to issue a new one.';
            window.showToast('Bot already exists — use Regenerate Token to get a new token', 'info');
        } else {
            delete tokenDisplay.dataset.token;
            tokenDisplay.textContent = 'Failed to load token';
        }
    } catch {
        delete tokenDisplay.dataset.token;
        tokenDisplay.textContent = 'Failed to load token';
    }
}

/**
 * Sets up application event handlers
 * @function
 * @export
 * @name setupApplicationHandlers
 */
export function setupApplicationHandlers() {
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
        btn.innerHTML = window.renderSpinner('sm') + ' Saving...';
        error.textContent = '';

        try {
            var result;
            if (currentAppId) {
                result = await PlexiAPI.updateApplication(currentAppId, data);
            } else {
                result = await PlexiAPI.createApplication(data);
            }

            if (result && !result.error) {
                window.showToast(currentAppId ? 'Application updated' : 'Application created', 'success');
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
            window.copyToClipboard(token, 'Token copied to clipboard');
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
        // Prefer the app whose token panel is open; fall back to the form
        // target only if the panel was never opened this session.
        var appId = tokenAppId || currentAppId;
        if (!appId) {
            window.showToast('Select an application first (click Token on its card)', 'error');
            return;
        }
        if (!confirm('Regenerate bot token? The old token will stop working immediately.')) return;
        try {
            var result = await PlexiAPI.regenerateBotToken(appId);
            if (result && !result.error) {
                var tokenDisplay = document.getElementById('bot-token-value');
                tokenDisplay.dataset.token = result.secret || result.token || '';
                tokenDisplay.textContent = result.secret || result.token || 'Token regenerated';
                tokenDisplay.dataset.revealed = 'true';
                window.showToast('Token regenerated', 'success');
            } else {
                window.showToast(result?.error?.message || 'Failed to regenerate token', 'error');
            }
        } catch {
            window.showToast('Failed to regenerate token', 'error');
        }
    });
}

// Classic-script callers resolve this through the bare global.
if (typeof window !== 'undefined') {
    window.loadApplications = loadApplications;
}