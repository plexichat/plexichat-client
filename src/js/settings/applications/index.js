/**
 * Settings Module - Applications/Bot Management
 * @module settings/applications
 */

import { settingsEscapeHtml, settingsEscapeAttribute } from '../utils.js';
import { PlexiAPI } from '../../api.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';

let currentAppId = null;

// Tracks which application's token panel is open so the Regenerate Token
// button targets the right application even without a prior edit.
let tokenAppId = null;

// The live bot-token secret is kept in module state, never in a DOM attribute.
// A value stored on `dataset.token` is readable by any script on the page and
// survives until explicitly deleted, so the masked display was only cosmetic.
const MASKED_TOKEN_DISPLAY = '••••••••••••••••';

// A bot token is handed to the client exactly once, when the bot is first
// created. Tell the user that this is the only chance to copy it — the
// webhook secret modal already does the same. Kept as a string constant so it
// is set from one place and never stores the secret itself.
const ONETIME_HINT_TEXT = 'This token is shown only once — copy it now with the Copy button. After you leave this panel it cannot be retrieved without regenerating.';
let currentBotToken = null;
let tokenRevealed = false;
let tokenPanelCleanupBound = false;

// Every token fetch/clear takes a ticket. An async response is applied only
// while its ticket is still current, so a slow response for a previously
// selected application can never repopulate the panel after the user switched
// apps, started another fetch, or left the section (which clears the secret).
let tokenRequestSeq = 0;

/**
 * Shows or hides the one-time "copy it now" warning. Hidden by default and on
 * every mask/clear so a stale warning never outlives the secret it refers to
 * (panel hide, app switch, account switch).
 * @param {boolean} visible
 * @returns {boolean} whether the hint element was found and updated
 */
function setOneTimeHintVisible(visible) {
    var hint = document.getElementById('bot-token-onetime-hint');
    if (!hint) return false;
    if (visible) hint.textContent = ONETIME_HINT_TEXT;
    hint.classList.toggle('hidden', !visible);
    return true;
}

/**
 * Resets the token display to its masked, attribute-free state. Also scrubs
 * legacy `dataset.token`/`dataset.revealed` attributes in case an older code
 * path (or a cached page) wrote the secret there.
 */
function syncRevealTokenButton() {
    var revealBtn = document.getElementById('reveal-token-btn');
    if (!revealBtn) return;
    revealBtn.setAttribute('aria-pressed', tokenRevealed ? 'true' : 'false');
    revealBtn.textContent = tokenRevealed ? 'Hide' : 'Reveal';
}

function maskTokenDisplay() {
    var tokenDisplay = document.getElementById('bot-token-value');
    // Keep the Reveal/Hide toggle in sync with the masked state on every
    // reset path (app switch, panel hide, regenerate), so the button never
    // claims the secret is visible after maskTokenDisplay() hid it.
    tokenRevealed = false;
    syncRevealTokenButton();
    if (!tokenDisplay) return;
    // The span doubles as the masked secret / loading placeholder / one-time
    // info copy. Strip assertive alert semantics on every reset so a previous
    // failure is never re-announced as a fresh one.
    tokenDisplay.removeAttribute('role');
    tokenDisplay.removeAttribute('aria-live');
    delete tokenDisplay.dataset.token;
    delete tokenDisplay.dataset.revealed;
    tokenDisplay.textContent = MASKED_TOKEN_DISPLAY;
    tokenRevealed = false;
    setOneTimeHintVisible(false);
}

/**
 * Paint a failed async token fetch into #bot-token-value as an assertive
 * alert. The span normally holds the masked secret, the loading placeholder
 * or the one-time info copy, so alert semantics belong only to this error
 * paint path; maskTokenDisplay() removes them again on reset. Screen readers
 * otherwise never learn that the API/permission/network round-trip failed.
 * @param {string} message
 */
function showTokenError(message) {
    var tokenDisplay = document.getElementById('bot-token-value');
    if (!tokenDisplay) return;
    tokenDisplay.setAttribute('role', 'alert');
    tokenDisplay.setAttribute('aria-live', 'assertive');
    tokenDisplay.textContent = message;
}

/**
 * Drops the in-memory secret and restores the masked display.
 * @function
 * @export
 * @name clearBotToken
 */
export function clearBotToken() {
    // Invalidate any in-flight token request: its response must not
    // repopulate the panel after the secret was deliberately dropped.
    tokenRequestSeq += 1;
    currentBotToken = null;
    maskTokenDisplay();
}

/**
 * Hides the token panel and clears any secret it was holding. Called whenever
 * the user leaves the Applications section so the secret cannot linger while
 * another settings panel is open.
 * @function
 * @export
 * @name hideBotTokenPanel
 */
export function hideBotTokenPanel() {
    clearBotToken();
    document.getElementById('app-token-container')?.classList.add('hidden');
}

/**
 * Wires panel-hide detection: leaving the Applications settings section
 * discards the secret so it cannot outlive the panel that displayed it.
 */
function bindTokenPanelCleanup() {
    if (tokenPanelCleanupBound) return;
    tokenPanelCleanupBound = true;

    var clearWhenSectionChanges = function() {
        var active = document.querySelector('.settings-section.active');
        if (active && active.id === 'applications-section') return;
        hideBotTokenPanel();
    };
    window.addEventListener('hashchange', clearWhenSectionChanges);
    window.addEventListener('popstate', clearWhenSectionChanges);

    // Capture phase runs before navigation.js can stop propagation on the link.
    document.addEventListener('click', function(event) {
        var target = event.target;
        if (!target || !target.closest) return;
        var link = target.closest('.settings-nav a[data-section]');
        if (link && link.dataset.section !== 'applications') hideBotTokenPanel();
    }, true);
}

/**
 * Loads applications from the API
 * @async
 * @function
 * @export
 * @name loadApplications
 */
/**
 * Monotonic claim counter for the shared applications-settings list.
 * Module-scoped so it survives reopening the settings section and same-tab
 * account switches: only the newest load for the still-current account may
 * paint (or clear the busy flag), so a slow response from a superseded load
 * or the previous account cannot overwrite the reopened list.
 */
let applicationsLoadGeneration = 0;

export async function loadApplications() {
    const list = document.getElementById('applications-list');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? globalThis.AppState?.currentUser?.user_id ?? '');
    const generation = (applicationsLoadGeneration += 1);
    const isCurrent = () =>
        generation === applicationsLoadGeneration
        && accountId === String(globalThis.AppState?.currentUser?.id ?? globalThis.AppState?.currentUser?.user_id ?? '');

    // The list is replaced wholesale once the fetch settles. Mark it busy
    // while the request is in flight so assistive tech does not read the
    // loading placeholder (or stale rows) as settled content.
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = window.renderInlineLoading('Loading applications...');

    try {
        const result = await PlexiAPI.getMyApplications();
        if (!isCurrent()) return;
        if (result && !result.error) {
            list.setAttribute('aria-busy', 'false');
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
                        deleteApplication(card.dataset.appId, btn);
                    });
                });
            }
        } else {
            list.setAttribute('aria-busy', 'false');
            // The async load failure was a purely visual inline error; give it
            // alert semantics so assistive tech is told the fetch failed.
            list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load applications</div>';
        }
    } catch (err) {
        if (!isCurrent()) return;
        list.setAttribute('aria-busy', 'false');
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load applications: ' + settingsEscapeHtml(err.message || 'Unknown error') + '</div>';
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

    clearFieldError('app-name', 'app-form-error');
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
    // Switching to edit a different application must discard any token that
    // was fetched for the previously selected app.
    clearBotToken();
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

// A successful delete rebuilds the list via loadApplications(), which
// detaches the clicked Delete button. Remember whether it held focus and the
// card slot it occupied, then move focus to the Delete button of the card
// that slides into that slot (scanning forward, then backward), or keep a
// focus stop on the list when no card remains -- mirroring refocusBotAction
// for server bot actions. A delete that never held focus must not steal it.
function refocusApplicationDelete(list, hadFocus, slot) {
    if (!hadFocus || !list) return;
    const cards = list.querySelectorAll('.application-card');
    const start = cards.length ? Math.min(Math.max(slot, 0), cards.length - 1) : 0;
    let nextBtn = null;
    for (let i = start; i < cards.length && !nextBtn; i += 1) {
        nextBtn = cards[i].querySelector('.delete-app-btn');
    }
    for (let i = start - 1; i >= 0 && !nextBtn; i -= 1) {
        nextBtn = cards[i].querySelector('.delete-app-btn');
    }
    if (nextBtn) {
        nextBtn.focus();
    } else {
        // No card left to host focus: keep a stop in the list so a keyboard
        // user is not dumped on <body>.
        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
        list.focus();
    }
}

/**
 * Deletes an application
 * @async
 * @function
 * @export
 * @name deleteApplication
 */
export async function deleteApplication(appId, deleteBtn) {
    if (!confirm('Are you sure you want to delete this application? This action cannot be undone.')) return;
    var list = document.getElementById('applications-list');
    var hadFocus = !!(deleteBtn && document.activeElement === deleteBtn);
    var card = deleteBtn ? deleteBtn.closest('.application-card') : null;
    var slot = card && list
        ? Array.prototype.indexOf.call(list.querySelectorAll('.application-card'), card)
        : -1;
    try {
        var result = await PlexiAPI.deleteApplication(appId);
        if (result && !result.error) {
            if (tokenAppId === String(appId)) tokenAppId = null;
            clearBotToken();
            window.showToast('Application deleted', 'success');
            await loadApplications();
            refocusApplicationDelete(
                document.getElementById('applications-list') || list, hadFocus, slot);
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
    // A new fetch (including switching to another app's token) must drop the
    // previous secret before any request is made, so it cannot linger in the
    // DOM or memory while the new token is in flight.
    clearBotToken();
    tokenAppId = String(appId);
    // Ticket for this fetch; clearBotToken() (app switch, panel hide,
    // regenerate) bumps the counter and makes this response stale.
    var requestSeq = tokenRequestSeq;
    tokenDisplay.innerHTML = window.renderInlineLoading('Loading...');
    container.classList.remove('hidden');

    try {
        var result = await PlexiAPI.getBotToken(appId);
        if (requestSeq !== tokenRequestSeq) return;
        if (result && !result.error && result.token) {
            currentBotToken = result.token;
            tokenDisplay.textContent = MASKED_TOKEN_DISPLAY;
            // This is the one and only time the secret is available. Warn the
            // user to copy it now, but keep it masked for the existing
            // Reveal/Copy flow and the no-secret-in-DOM guarantee.
            setOneTimeHintVisible(true);
        } else if (result?.error?.code === 400) {
            // Bot already exists: tokens are shown exactly once at creation
            // and cannot be retrieved again. Show state instead of failure.
            tokenDisplay.textContent = 'Token was shown only when the bot was created. Use Regenerate Token to issue a new one.';
            window.showToast('Bot already exists — use Regenerate Token to get a new token', 'info');
        } else {
            showTokenError('Failed to load token');
        }
    } catch {
        if (requestSeq !== tokenRequestSeq) return;
        showTokenError('Failed to load token');
    }
}

/**
 * Sets up application event handlers
 * @function
 * @export
 * @name setupApplicationHandlers
 */
export function setupApplicationHandlers() {
    // Paint the toggle's initial pressed/label state up front: the shipped
    // markup (or a cached page) may omit aria-pressed, and no fetch/mask
    // path runs before the panel can first be shown.
    syncRevealTokenButton();
    document.getElementById('create-app-btn')?.addEventListener('click', function() {
        currentAppId = null;
        clearBotToken();
        showAppForm(null);
    });

    document.getElementById('cancel-app-btn')?.addEventListener('click', function() {
        document.getElementById('app-form-container').classList.add('hidden');
        currentAppId = null;
        clearBotToken();
    });

    document.getElementById('app-form')?.addEventListener('submit', async function(e) {
        e.preventDefault();
        var error = document.getElementById('app-form-error');
        var nameInput = document.getElementById('app-name');
        var name = nameInput.value.trim();

        clearFieldError('app-name', 'app-form-error');
        if (!name) {
            flagFieldError('app-name', 'app-form-error', 'Application name is required');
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
        // A disabled button with a busy label is silent to assistive tech;
        // expose the in-flight state through aria-busy like sibling
        // settings submit handlers, and clear it in finally below.
        btn.setAttribute('aria-busy', 'true');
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
                // Mirror the accepted settings field-error contract: a failed
                // async save must flag, link, announce and focus the offending
                // control just like the client-side empty-name path above.
                flagFieldError('app-name', 'app-form-error', error.textContent);
            }
        } catch {
            error.textContent = 'Failed to save application';
            flagFieldError('app-name', 'app-form-error', error.textContent);
        } finally {
            btn.disabled = false;
            btn.removeAttribute('aria-busy');
            btn.innerHTML = btn.dataset.originalText || 'Save';
        }
    });

    // Token handlers — the secret lives in module state, never in the DOM.
    document.getElementById('copy-token-btn')?.addEventListener('click', function() {
        if (currentBotToken) {
            window.copyToClipboard(currentBotToken, 'Token copied to clipboard');
        }
    });

    document.getElementById('reveal-token-btn')?.addEventListener('click', function() {
        var tokenDisplay = document.getElementById('bot-token-value');
        // Bail out before flipping any state when the display is missing:
        // flipping tokenRevealed first and then dereferencing a null
        // display threw mid-handler and desynced the internal state from
        // the button, so the next click masked instead of revealing.
        if (!currentBotToken || !tokenDisplay) return;
        tokenRevealed = !tokenRevealed;
        tokenDisplay.textContent = tokenRevealed ? currentBotToken : MASKED_TOKEN_DISPLAY;
        // The toggle label/pressed state must follow the secret's visibility:
        // a button still reading "Reveal" while the token is on screen (with
        // no aria-pressed) gives sighted and assistive-tech users no cue that
        // a second click will hide it again.
        syncRevealTokenButton();
        // Keep focus on the toggle, as the auth password toggles do
        // (login.js/register.js/reset-password-page.js): explicitly
        // restoring it keeps the toggle the keyboard target across the
        // flip instead of leaving focus to chance after the sync rewrites
        // the button's contents.
        var revealBtn = document.getElementById('reveal-token-btn');
        if (revealBtn && typeof revealBtn.focus === 'function') revealBtn.focus();
    });

    document.getElementById('regenerate-token-btn')?.addEventListener('click', async function(e) {
        // Prefer the app whose token panel is open; fall back to the form
        // target only if the panel was never opened this session.
        var appId = tokenAppId || currentAppId;
        if (!appId) {
            window.showToast('Select an application first (click Token on its card)', 'error');
            return;
        }
        if (!confirm('Regenerate bot token? The old token will stop working immediately.')) return;

        // Ticket for this regeneration: a later app switch or panel hide bumps
        // tokenRequestSeq, and the response must then not be painted into a
        // display that no longer belongs to this application.
        var requestSeq = tokenRequestSeq;

        // Regeneration is an async round-trip that silently invalidates the old
        // token. Disable the button and show in-progress feedback so an impatient
        // double-click cannot fire a second regeneration (which would discard the
        // secret the user may already have copied). Same pattern as save-app-btn.
        var btn = e.currentTarget;
        if (btn) {
            btn.disabled = true;
            btn.setAttribute('aria-busy', 'true');
            btn.dataset.originalText = 'Regenerate';
            btn.innerHTML = window.renderSpinner('sm') + ' Regenerating...';
        }
        try {
            var result = await PlexiAPI.regenerateBotToken(appId);
            if (requestSeq !== tokenRequestSeq) {
                // The panel moved on while the request was in flight; the old
                // token is already invalid, but its replacement belongs to a
                // different application than the one now displayed.
                return;
            }
            if (result && !result.error) {
                var newSecret = result.secret || result.token || '';
                currentBotToken = newSecret;
                // Keep the freshly issued secret masked by default; it is
                // exposed through Reveal/Copy and cleared on panel hide.
                maskTokenDisplay();
                if (!newSecret) {
                    document.getElementById('bot-token-value').textContent = 'Token regenerated';
                } else {
                    // A regenerated secret is also only returned once; give the
                    // same copy-now warning as a freshly issued token.
                    setOneTimeHintVisible(true);
                }
                window.showToast('Token regenerated', 'success');
            } else {
                window.showToast(result?.error?.message || 'Failed to regenerate token', 'error');
            }
        } catch {
            window.showToast('Failed to regenerate token', 'error');
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.removeAttribute('aria-busy');
                btn.innerHTML = btn.dataset.originalText || 'Regenerate';
            }
        }
    });

    bindTokenPanelCleanup();
}

// Classic-script callers resolve this through the bare global.
if (typeof window !== 'undefined') {
    window.loadApplications = loadApplications;
}