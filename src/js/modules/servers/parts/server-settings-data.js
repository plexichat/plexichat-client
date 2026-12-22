/**
 * Settings-tab data loaders: emoji, invites, webhooks, bans, audit log, presets.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import { getAuthenticatedMediaUrl } from '../../../ui/media.js';
import { setLimitHint } from './limit-hint-aria.js';
// The webhook-secret dialog joins the shared modal stack: openModal moves
// focus into it, adds dialog semantics and traps Tab; closeModal restores
// focus to the control that opened it instead of dropping it on <body>.
import { openModal, closeModal } from '../../../ui/modal.js';
import {
  escapeCssSelector,
} from './server-join-ui.js';

import {
  serverActivity,
} from './server-activity.js';

// Escape/sanitize with the canonical static helpers from ui/sanitize.js, never
// the mutable `window.escapeHtml` / `window.escapeAttribute` / `window.sanitizeUrl`
// bridges installed by ui/index.js. Those globals are plain writable properties:
// a page script or DOM-clobbering gadget can replace them with identity
// functions, turning every server-controlled field rendered below (emoji names,
// invite codes, webhook names, ban reasons, audit targets, ...) into a stored-XSS
// sink. Static imports are the exact same functions, so behaviour is unchanged.
import {
  escapeHtml,
  escapeAttribute,
  sanitizeUrl,
} from '../../../ui/sanitize.js';

// Field-level validation feedback for the webhook create form: flag the
// offending control, link + announce the message and focus it, then clear on
// correction (same contract as the server-settings form).
import {
  flagFieldError,
  clearFieldError,
} from '../../../app/form-field-errors.js';

// Windowed rendering for the server-controlled ban list. A server can carry an
// arbitrary number of bans; mounting one row (and one listener) per entry made
// opening the moderation tab a DOM/CPU DoS, and the whole set was rebuilt on
// every unban. Importing this installs window.BoundedList (same pattern as the
// audit-log, bot-directory and scheduled-message lists).
import '../../../ui/bounded-list.js';
import { getDateTimeFormatter } from '../../../ui/format.js';

// In-flight server moderation mutations (currently unban), keyed to the
// signed-in account so a same-tab account switch cannot inherit another
// account's guard. A rapid double-click on Unban must not fire the same
// mutation twice; the key is released in `finally` so a refused unban can be
// retried.
let _serverMutationAccountScope = null;
const _serverMutationsInFlight = new Set();

function _serverMutationKey(action, serverId, userId) {
    const state = globalThis.AppState || (globalThis.window && globalThis.window.AppState);
    const id = state?.currentUser?.id ?? state?.currentUser?.user_id;
    const scope = id == null ? '' : String(id);
    if (scope !== _serverMutationAccountScope) {
        // A different account owns the view now: drop every guard left by the
        // previous one so a late release cannot suppress this account's action.
        _serverMutationAccountScope = scope;
        _serverMutationsInFlight.clear();
    }
    return `${scope}|${action}|${String(serverId)}|${String(userId)}`;
}

async function loadChannelSettings(serverId) {
    const defaultSelect = document.getElementById('default-channel-select');
    const systemSelect = document.getElementById('system-channel-select');
    if (!defaultSelect || !systemSelect) return;
    
    // Get channels for this server
    const channels = AppState.channels[serverId] || [];
    const textChannels = channels.filter(c => c.channel_type === 'text');
    
    // Get current server settings
    const server = AppState.servers.find(s => String(s.id) === String(serverId));
    
    // Populate default channel select
    defaultSelect.innerHTML = '<option value="">Select a channel...</option>' + 
        textChannels.map(c => `<option value="${escapeAttribute(String(c.id))}" ${String(c.id) === String(server?.default_channel_id) ? 'selected' : ''}>#${escapeHtml(c.name)}</option>`).join('');
    
    // Populate system channel select
    systemSelect.innerHTML = '<option value="">None (disabled)</option>' + 
        textChannels.map(c => `<option value="${escapeAttribute(String(c.id))}" ${String(c.id) === String(server?.system_channel_id) ? 'selected' : ''}>#${escapeHtml(c.name)}</option>`).join('');
}

/**
 * Monotonic claim counter for the shared emoji-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let emojiSettingsLoadGeneration = 0;

async function loadServerEmoji(serverId) {
    const list = document.getElementById('server-emoji-list');
    const limitHint = document.getElementById('emoji-limit-hint');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (emojiSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list (or its limit hint). Require this to
    // be the newest request and the still-active server and account before
    // touching the DOM.
    const isCurrent = () =>
        generation === emojiSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading emoji...');

    const result = await PlexiAPI.getServerEmojis(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load emoji</div>';
        return;
    }

    const emoji = Array.isArray(result) ? result : [];

    // Update limit hint
    setLimitHint(limitHint, emoji.length);

    if (emoji.length === 0) {
        list.innerHTML = '<div class="empty">No custom emoji yet. Upload some!</div>';
        return;
    }
    
    list.innerHTML = emoji.map(e => `
        <div class="emoji-item" data-emoji-id="${escapeAttribute(e.id)}">
            <img src="${sanitizeUrl(getAuthenticatedMediaUrl(e.url))}" alt=":${escapeAttribute(e.name)}:" class="emoji-preview" loading="lazy">
            <div class="emoji-info">
                <span class="emoji-name">:${escapeHtml(e.name)}:</span>
                <span class="emoji-uploader">by ${escapeHtml(e.uploader_username || 'Unknown')}</span>
            </div>
            <div class="emoji-actions">
                <button class="icon-btn copy-emoji-btn" title="Copy emoji code" aria-label="Copy emoji code" data-code=":${escapeAttribute(e.name)}:">
                    <i class="ph ph-copy-simple"></i>
                </button>
                <button class="icon-btn delete-emoji-btn" title="Delete emoji" aria-label="Delete emoji" data-emoji-id="${escapeAttribute(e.id)}" data-emoji-name="${escapeAttribute(e.name)}">
                    <i class="ph ph-trash"></i>
                </button>
            </div>
        </div>
    `).join('');
    
    // Add event listeners
    list.querySelectorAll('.copy-emoji-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            window.copyToClipboard(btn.dataset.code, 'Emoji code copied!');
        });
    });
    
    list.querySelectorAll('.delete-emoji-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const emojiId = btn.dataset.emojiId;
            const emojiName = btn.dataset.emojiName;
            if (!confirm(`Delete emoji :${emojiName}:?`)) return;
            
            const result = await PlexiAPI.deleteEmoji(serverId, emojiId);
            if (result.error) {
                window.showToast('Failed to delete emoji: ' + result.error.message, 'error');
            } else {
                window.showToast('Emoji deleted', 'success');
                loadServerEmoji(serverId);
            }
        });
    });
}

/**
 * Monotonic claim counter for the shared invites-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let invitesSettingsLoadGeneration = 0;

/** Expiry as epoch-ms: accepts epoch seconds, epoch ms, ISO strings and Date. */
function inviteExpiryMs(value) {
    if (!value) return 0;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) {
        return numeric < 1e12 ? numeric * 1000 : numeric; // seconds -> ms
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Shared, bounded formatter for the invite-list expiry label.
 *
 * Each invite row used to call Date#toLocaleString() for its expiry, which
 * allocates a fresh Intl.DateTimeFormat per row, per render. Reloading the
 * tab (or revoking one invite) rebuilt the whole list, so N rows paid for N
 * formatter builds even when the labels were identical. The label is a pure
 * function of the instant plus the page-lifetime locale/timezone, so only
 * the immutable formatter is shared: every row still passes its own value to
 * .format(), and the bounded cache (ui/format.js) caps retention.
 */
const INVITE_EXPIRY_FORMAT_KIND = 'server-invite-expiry';
// ECMA-402 ToDateTimeOptions("date", "any"): a bare toLocaleString() fills in
// these seven fields as "numeric", keeping output byte-identical in every locale.
const INVITE_EXPIRY_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
});

/** Format an invite expiry (epoch ms) exactly as the old per-row call did. */
export function formatInviteExpiry(expiryMs) {
    const date = new Date(expiryMs);
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getDateTimeFormatter(INVITE_EXPIRY_FORMAT_KIND, INVITE_EXPIRY_FORMAT_OPTIONS).format(date);
}

async function loadServerInvites(serverId) {
    const list = document.getElementById('server-invites-list');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (invitesSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list. Require this to be the newest
    // request and the still-active server and account before touching the DOM.
    const isCurrent = () =>
        generation === invitesSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading invites...');

    const result = await PlexiAPI.getServerInvites(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error">Failed to load invites</div>';
        return;
    }

    const invites = Array.isArray(result) ? result : [];

    if (invites.length === 0) {
        list.innerHTML = '<div class="empty-state">No active invites</div>';
        return;
    }
    
    const toCount = (value) => {
        const n = Number(value);
        return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    };
    list.innerHTML = invites.map(invite => {
        const uses = toCount(invite.uses);
        const maxUses = invite.max_uses ? toCount(invite.max_uses) : 0;
        const usesText = `${uses}${maxUses ? '/' + maxUses : ''} uses`;
        const expiryMs = inviteExpiryMs(invite.expires_at);
        const isExpired = expiryMs > 0 && expiryMs <= Date.now();
        // Support the boolean flag, the timestamp form and the legacy alias.
        const isRevoked = Boolean(invite.revoked ?? invite.revoked_at ?? invite.is_revoked);
        // max_uses = 0 is unlimited (the backend redeem guard); at or over
        // the cap the invite is dead even with a future or no expiry, so
        // surface it like an expired invite instead of an active row.
        const isExhausted = maxUses > 0 && uses >= maxUses;
        const expiryText = expiryMs
            ? `Expires: ${formatInviteExpiry(expiryMs)}`
            : 'No expiry';
        const stateLabel = isRevoked ? 'Revoked' : (isExpired ? 'Expired' : (isExhausted ? 'Exhausted' : ''));
        const stateClass = isRevoked ? 'is-revoked' : (isExpired ? 'is-expired' : 'is-exhausted');
        return `
        <div class="invite-item ${isRevoked || isExpired || isExhausted ? 'is-inactive' : ''}" data-code="${escapeAttribute(encodeURIComponent(invite.code))}" data-revoked="${isRevoked ? 'true' : 'false'}">
            <div class="invite-info">
                <span class="invite-code">${escapeHtml(invite.code)}</span>
                <span class="invite-uses">${escapeHtml(usesText)}</span>
                <span class="invite-creator">by ${escapeHtml(invite.inviter?.username || 'Unknown')}</span>
                <span class="invite-expiry">${escapeHtml(expiryText)}</span>
                ${stateLabel ? `<span class="invite-state ${stateClass}">${stateLabel}</span>` : ''}
            </div>
            <button class="btn btn-small btn-danger delete-invite-btn" title="Delete this invite">Delete</button>
        </div>
    `;
    }).join('');
    
    list.querySelectorAll('.delete-invite-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const inviteItem = btn.closest('.invite-item');
            const code = decodeURIComponent(inviteItem.dataset.code || '');

            // A revoke/delete is destructive and irreversible: require an
            // explicit confirmation before touching the invite at all.
            if (!window.confirm('Delete this invite? The link will stop working immediately.')) return;

            // The row is removed on success, so a keyboard user's focus would
            // fall to <body> and they would have to tab back into the settings
            // modal to revoke the next invite. Remember that the action was
            // keyboard-started, and the row slot, so focus can be handed to
            // the button that slides into it (same contract as the bots list).
            const startedFromKeyboard = document.activeElement === btn;
            const slot = [...list.querySelectorAll('.delete-invite-btn')].indexOf(btn);

            // Disable button and show loading state
            btn.disabled = true;
            btn.innerHTML = window.renderSpinner('xs') + ' Deleting...';
            
            const result = await PlexiAPI.deleteInvite(code);
            if (result.error) {
                const reason = result.error.message ? ': ' + result.error.message : '';
                window.showToast('Failed to delete invite' + reason, 'error');
                btn.disabled = false;
                btn.textContent = 'Delete';
                // Disabling the button dropped focus; return it to the
                // retryable control unless the user moved somewhere else.
                if (startedFromKeyboard
                    && (document.activeElement === btn
                        || document.activeElement === document.body
                        || !document.activeElement)) {
                    btn.focus();
                }
            } else {
                // Reflect the new state immediately: mark it revoked before
                // dropping the row so no stale "active" state survives.
                inviteItem.classList.add('is-inactive');
                inviteItem.dataset.revoked = 'true';
                const stateEl = inviteItem.querySelector('.invite-state');
                if (stateEl) {
                    stateEl.textContent = 'Revoked';
                    stateEl.className = 'invite-state is-revoked';
                }
                btn.disabled = true;
                btn.textContent = 'Revoked';
                window.showToast('Invite revoked and deleted', 'success');
                inviteItem.remove();
                // Check if list is now empty
                if (list.querySelectorAll('.invite-item').length === 0) {
                    list.innerHTML = '<div class="empty-state">No active invites</div>';
                }
                // Reclaim focus only when nothing else took it meanwhile:
                // never steal it from where the user moved on purpose.
                const focusLost = !document.activeElement
                    || document.activeElement === document.body
                    || !document.contains(document.activeElement);
                if (startedFromKeyboard && focusLost) {
                    const remaining = [...list.querySelectorAll('.delete-invite-btn')];
                    const next = remaining[Math.min(Math.max(slot, 0), remaining.length - 1)];
                    if (next) {
                        next.focus();
                    } else {
                        // No row left to host focus: keep a stop on the list
                        // so a keyboard user is not dumped on <body>.
                        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
                        list.focus();
                    }
                }
            }
        });
    });
}

/**
 * Monotonic claim counter for the shared webhook-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let webhooksSettingsLoadGeneration = 0;

async function loadServerWebhooks(serverId) {
    const list = document.getElementById('server-webhooks-list');
    const channelSelect = document.getElementById('webhook-channel-select');
    if (!list || !channelSelect) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (webhooksSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list. Require this to be the newest
    // request and the still-active server and account before touching the DOM.
    const isCurrent = () =>
        generation === webhooksSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading webhooks...');

    const channels = AppState.channels?.[serverId] || [];
    const textChannels = channels.filter(ch => (ch.channel_type || '').toLowerCase() === 'text');
    channelSelect.innerHTML = '<option value="">Select a channel...</option>' +
        textChannels.map(ch => `<option value="${escapeAttribute(String(ch.id))}">${escapeHtml(ch.name || 'unnamed')}</option>`).join('');

    const result = await PlexiAPI.getServerWebhooks(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load webhooks</div>';
        return;
    }

    renderServerWebhooksList(serverId, Array.isArray(result) ? result : []);
}

function openWebhookSecretModal(webhookUrl) {
    if (!webhookUrl) return;

    let modal = document.getElementById('webhook-secret-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'webhook-secret-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-content-has-body">
                <div class="modal-header modal-header-has-close">
                    <h2>Webhook Secret</h2>
                    <button class="close-btn" data-close aria-label="Close webhook secret dialog" title="Close webhook secret dialog">&times;</button>
                </div>
                <div class="modal-body">
                    <p class="settings-hint">Store this securely. You may not be able to retrieve it again without regenerating.</p>
                    <div class="form-group">
                        <label for="webhook-secret-url">Webhook URL</label>
                        <input id="webhook-secret-url" class="form-input" type="text" readonly>
                    </div>
                    <div class="form-group">
                        <label for="webhook-secret-token">Webhook Secret Token</label>
                        <input id="webhook-secret-token" class="form-input" type="text" readonly>
                    </div>
                </div>
                <div class="modal-actions">
                    <button class="btn btn-secondary" id="copy-webhook-token-btn">Copy Token</button>
                    <button class="btn btn-secondary" id="copy-webhook-url-btn">Copy URL</button>
                    <button class="btn btn-primary" data-close>Done</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('.modal-overlay')?.addEventListener('click', () => closeModal('webhook-secret-modal'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => closeModal('webhook-secret-modal'));
        });

        modal.querySelector('#copy-webhook-token-btn')?.addEventListener('click', () => {
            const tokenInput = document.getElementById('webhook-secret-token');
            if (!tokenInput?.value) return;
            window.copyToClipboard(tokenInput.value, 'Webhook token copied');
        });

        modal.querySelector('#copy-webhook-url-btn')?.addEventListener('click', () => {
            const urlInput = document.getElementById('webhook-secret-url');
            if (!urlInput?.value) return;
            window.copyToClipboard(urlInput.value, 'Webhook URL copied');
        });
    }

    const urlInput = modal.querySelector('#webhook-secret-url');
    const tokenInput = modal.querySelector('#webhook-secret-token');
    if (urlInput) urlInput.value = webhookUrl;
    if (tokenInput) tokenInput.value = webhookUrl.split('/').pop() || '';

    openModal('webhook-secret-modal');
}

function renderServerWebhooksList(serverId, webhooks) {
    const list = document.getElementById('server-webhooks-list');
    if (!list) return;

    if (!webhooks.length) {
        list.innerHTML = '<div class="empty-state">No webhooks configured for this server.</div>';
        return;
    }

    list.innerHTML = webhooks.map(w => {
        const channel = (AppState.channels?.[serverId] || []).find(ch => String(ch.id) === String(w.channel_id));
        const avatarUrl = w.avatar_url ? getAuthenticatedMediaUrl(w.avatar_url) : '';
        const avatarHtml = avatarUrl
            ? `<img src="${sanitizeUrl(avatarUrl)}" alt="${escapeAttribute(w.name || 'Webhook')} avatar" class="webhook-item-avatar">`
            : `<div class="webhook-item-avatar-fallback"><i class="ph ph-user"></i></div>`;
        const signedBadge = w.require_signed_deliveries
            ? '<span class="webhook-item-badge" title="Unsigned executions are rejected even with a valid token">Signed</span>'
            : '';

        return `
            <div class="webhook-item" data-webhook-id="${escapeAttribute(String(w.id))}" data-webhook-name="${escapeAttribute(w.name || 'Webhook')}" data-requires-signature="${w.require_signed_deliveries ? '1' : '0'}">
                ${avatarHtml}
                <div class="webhook-item-main">
                    <div class="webhook-item-name">${escapeHtml(w.name || 'Webhook')} ${signedBadge}</div>
                    <div class="webhook-item-meta">
                        <span>ID: ${escapeHtml(String(w.id))}</span>
                        <span>Channel: #${escapeHtml(channel?.name || String(w.channel_id))}</span>
                    </div>
                </div>
                <div class="webhook-item-actions">
                    <button class="btn btn-secondary btn-small webhook-copy-url-btn">Copy URL</button>
                    <button class="btn btn-secondary btn-small webhook-regenerate-btn">Regenerate Token</button>
                    <button class="btn btn-secondary btn-small webhook-edit-btn">Edit</button>
                    <button class="btn btn-danger btn-small webhook-delete-btn">Delete</button>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.webhook-copy-url-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            // SECURITY (F4): secrets are never cached client-side; they are
            // shown once (modal) at creation/regeneration. Copying again
            // requires regenerating the token.
            window.showToast('Webhook URL is only shown at creation or after regenerating the token.', 'error');
        });
    });

    list.querySelectorAll('.webhook-regenerate-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;
            if (!confirm('Regenerate token? Existing integrations will stop working until updated.')) return;

            const result = await PlexiAPI.regenerateWebhookToken(webhookId);
            if (result?.error) {
                window.showToast('Failed to regenerate webhook token: ' + result.error.message, 'error');
                return;
            }

            const urlText = result?.url || '';
            if (urlText) {
                openWebhookSecretModal(urlText);
                window.showToast('Token regenerated', 'success');
            } else {
                window.showToast('Token regenerated', 'success');
            }
        });
    });

    list.querySelectorAll('.webhook-edit-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const item = e.target.closest('.webhook-item');
            const webhookId = item?.dataset.webhookId;
            if (!webhookId) return;

            // Prefill from the stored name, never from .webhook-item-name's
            // textContent: that node also holds the "Signed" badge, so
            // accepting the prefill would append the badge to the name.
            const currentName = item?.dataset.webhookName || '';
            const newName = prompt('Webhook name', currentName);
            if (newName === null) return;

            const newAvatar = prompt('Webhook avatar URL (leave blank to clear)', '');
            if (newAvatar === null) return;

            const requireSigned = confirm(
                'Require signed deliveries?\n\nOK = reject unsigned executions even with a valid token (Ed25519 signature required)\nCancel = token alone is sufficient'
            );

            const payload = { name: newName.trim(), require_signed_deliveries: requireSigned };
            payload.avatar_url = newAvatar.trim();

            const result = await PlexiAPI.updateWebhook(webhookId, payload);
            if (result?.error) {
                window.showToast('Failed to update webhook: ' + result.error.message, 'error');
                return;
            }

            window.showToast('Webhook updated', 'success');
            loadServerWebhooks(serverId);
        });
    });

    list.querySelectorAll('.webhook-delete-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const webhookId = e.target.closest('.webhook-item')?.dataset.webhookId;
            if (!webhookId) return;
            if (!confirm('Delete this webhook?')) return;

            const result = await PlexiAPI.deleteWebhook(webhookId);
            if (result?.error) {
                window.showToast('Failed to delete webhook: ' + result.error.message, 'error');
                return;
            }
            window.showToast('Webhook deleted', 'success');
            loadServerWebhooks(serverId);
        });
    });
}

async function createServerWebhook(serverId) {
    const createBtn = document.getElementById('create-webhook-btn');
    // Mirror the Overview / Channels / Role / AutoMod guards: a double click
    // (or a programmatic dispatch while disabled) must not start a second
    // create that would leave a duplicate webhook behind.
    if (createBtn?.disabled) return;
    const channelSelect = document.getElementById('webhook-channel-select');
    const nameInput = document.getElementById('webhook-name-input');
    const avatarInput = document.getElementById('webhook-avatar-input');
    const requireSignedInput = document.getElementById('webhook-require-signed-input');
    const resultEl = document.getElementById('webhook-create-result');

    if (!channelSelect || !nameInput || !avatarInput || !resultEl) return;

    const channelId = (channelSelect.value || '').trim();
    const name = (nameInput.value || '').trim();
    const avatarUrl = (avatarInput.value || '').trim();
    const requireSigned = Boolean(requireSignedInput?.checked);

    // Clear any stale invalid state from a previous failed submit.
    clearFieldError('webhook-channel-select', 'webhook-create-error');
    clearFieldError('webhook-name-input', 'webhook-create-error');

    if (!channelId) {
        flagFieldError('webhook-channel-select', 'webhook-create-error', 'Select a channel for the webhook');
        window.showToast('Select a channel for the webhook', 'error');
        return;
    }
    if (!name) {
        flagFieldError('webhook-name-input', 'webhook-create-error', 'Webhook name is required');
        window.showToast('Webhook name is required', 'error');
        return;
    }

    // Disable synchronously before the first await so a re-entrant call
    // sees the guard; release in finally on success, refusal and failure.
    if (createBtn?.disabled) return;
    if (createBtn) {
        createBtn.disabled = true;
        createBtn.setAttribute('aria-busy', 'true');
    }
    let created = false;
    try {
        const result = await PlexiAPI.createWebhook(channelId, name, avatarUrl || null, requireSigned);
        if (result?.error) {
            resultEl.textContent = '';
            window.showToast('Failed to create webhook: ' + result.error.message, 'error');
            return;
        }

        const urlText = result?.url || '';
        if (urlText) {
            resultEl.textContent = 'Webhook created. Secret shown below.';
            openWebhookSecretModal(urlText);
        } else {
            resultEl.textContent = 'Webhook created.';
        }

        nameInput.value = '';
        avatarInput.value = '';
        window.showToast('Webhook created', 'success');
        created = true;
    } catch (err) {
        // request() throws on a transport failure; without this the click
        // handler rejected and the user saw no feedback at all.
        const reason = typeof err?.message === 'string' ? err.message.trim() : '';
        window.showToast('Failed to create webhook: ' + (reason || 'request failed'), 'error');
    } finally {
        if (createBtn) {
            createBtn.disabled = false;
            createBtn.removeAttribute('aria-busy');
        }
    }
    // Reload outside the guard's try so a reload transport failure is not
    // reported as a failed create after the success toast.
    if (created) await loadServerWebhooks(serverId);
}

async function sendWebhookTestMessage() {
    const idInput = document.getElementById('webhook-test-id');
    const tokenInput = document.getElementById('webhook-test-token');
    const contentInput = document.getElementById('webhook-test-content');
    if (!idInput || !tokenInput || !contentInput) return;

    clearFieldError('webhook-test-id', 'webhook-test-id-error');
    clearFieldError('webhook-test-token', 'webhook-test-token-error');

    const webhookId = (idInput.value || '').trim();
    const token = (tokenInput.value || '').trim();
    const content = (contentInput.value || '').trim();

    if (!webhookId || !token) {
        if (!token) flagFieldError('webhook-test-token', 'webhook-test-token-error', 'Webhook token is required');
        if (!webhookId) flagFieldError('webhook-test-id', 'webhook-test-id-error', 'Webhook ID is required');
        window.showToast('Webhook ID and token are required', 'error');
        return;
    }

    const result = await PlexiAPI.executeWebhook(webhookId, token, content || 'Webhook test message', { wait: false });
    if (result?.error) {
        window.showToast('Webhook test failed: ' + result.error.message, 'error');
        return;
    }
    window.showToast('Webhook test message sent', 'success');
}

// Counters make the before/after effect of windowing measurable in the unit
// test: the row template is now built only for mounted rows instead of once per
// ban in the response. This does not change the rendered markup.
export const banRowStats = { computations: 0 };
export function resetBanRowStats() { banRowStats.computations = 0; }

/**
 * The exact markup the former full-render path produced for one ban. Every
 * value still goes through the same static escapers (never the mutable
 * window.* bridges), so the attribute/text XSS guards are unchanged.
 * @param {*} ban
 * @returns {string}
 */
export function banRowHtml(ban) {
    banRowStats.computations += 1;
    return `
        <div class="ban-item" data-user-id="${escapeAttribute(String(ban.user_id))}">
            <div class="ban-info">
                <span class="ban-username">${escapeHtml(ban.user?.username || 'Unknown User')}</span>
                <span class="ban-reason">${ban.reason ? escapeHtml(ban.reason) : 'No reason provided'}</span>
            </div>
            <button class="btn btn-small btn-secondary unban-btn" title="Unban this user">Unban</button>
        </div>
    `;
}

/**
 * Monotonic claim counter for the shared bans-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let bansSettingsLoadGeneration = 0;

async function loadServerBans(serverId) {
    const list = document.getElementById('bans-list');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (bansSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list (or leave a stale window bound to
    // the previous server's bans). Require this to be the newest request and
    // the still-active server and account before touching the DOM.
    const isCurrent = () =>
        generation === bansSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    // Drop any scroll listener/bookkeeping left by a previous render (also on
    // the error/empty paths below) so switching servers cannot leave a stale
    // window pointing at the old server's data.
    window.BoundedList.dispose(list);
    showElementLoading(list, 'Loading bans...');

    const result = await PlexiAPI.getBans(serverId);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load bans</div>';
        return;
    }

    const bans = Array.isArray(result) ? result : [];

    if (bans.length === 0) {
        list.innerHTML = '<div class="empty-state">No banned users</div>';
        return;
    }

    // Only a bounded, keyed window is mounted. The spacers keep the scroll
    // height of the full list and rows that survive a scroll swap keep their
    // exact node (and listener). Row markup is byte-for-byte the old template.
    window.BoundedList.render(list, bans, {
        viewportContainer: list,
        getKey: (ban, index) => `ban:${index}:${String(ban?.user_id ?? '')}`,
        createItem: (ban) => {
            const template = document.createElement('template');
            template.innerHTML = banRowHtml(ban);
            const row = template.content.firstElementChild;
            // The listener is bound to the mounted row and captures the
            // serverId of THIS render. A later render for another server
            // replaces every node, so no old handler can unban on the wrong
            // server. Keyed reconciliation reuses the same node/listener for
            // rows that stay in the window.
            row.querySelector('.unban-btn').addEventListener('click', async () => {
                const userId = row.dataset.userId;
                const key = _serverMutationKey('unban', serverId, userId);
                if (_serverMutationsInFlight.has(key)) return;
                _serverMutationsInFlight.add(key);
                try {
                    const res = await PlexiAPI.unbanMember(serverId, userId);
                    if (res.error) {
                        window.showToast('Failed to unban user', 'error');
                    } else {
                        window.showToast('User unbanned', 'success');
                        loadServerBans(serverId);
                    }
                } finally {
                    _serverMutationsInFlight.delete(key);
                }
            });
            return row;
        },
    });
}

/**
 * Monotonic claim counter for the shared audit-log-settings list, like the
 * sibling tab loaders above. Module-scoped so it survives reopening the
 * settings modal and same-tab server / account switches: a slow response for
 * a server the user already left must not paint that server's entries into
 * the reused list.
 */
let auditLogSettingsLoadGeneration = 0;

async function loadServerAuditLog(serverId) {
    const list = document.getElementById('audit-log-list');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (auditLogSettingsLoadGeneration += 1);
    // Require this to be the newest request and the still-active account
    // before touching the DOM. A direct caller outside the settings view has
    // no current-server context to compare against, so an unset current
    // server does not fence the load (same allowance as the AutoMod loader).
    const isCurrent = () => {
        const currentServerId = String(globalThis.AppState?.currentServer?.id ?? '');
        return generation === auditLogSettingsLoadGeneration
            && accountId === String(globalThis.AppState?.currentUser?.id ?? '')
            && (currentServerId === '' || contextServerId === currentServerId);
    };

    showElementLoading(list, 'Loading audit log...');

    const result = await PlexiAPI.getAuditLog(serverId, 50);
    if (!isCurrent()) return;
    if (result.error) {
        list.innerHTML = '<div class="error" role="alert" aria-live="assertive">Failed to load audit log</div>';
        return;
    }

    const entries = Array.isArray(result) ? result : (result.entries || []);

    if (entries.length === 0) {
        // #audit-log-list is a plain region (no live semantics of its own), so
        // a bare "No audit log entries" was both silent and unexplained. Make
        // the empty state a polite status and say what will fill it.
        list.innerHTML = '<div class="empty-state" role="status" aria-live="polite"><p>No audit log entries yet.</p><p class="empty-hint">Server changes such as channel, role or member updates will appear here.</p></div>';
        return;
    }
    
    list.innerHTML = entries.map(entry => `
        <div class="audit-entry">
            <div class="audit-info">
                <span class="audit-user">${escapeHtml(entry.user?.username || 'Unknown')}</span>
                <span class="audit-action">${escapeHtml(formatAuditAction(entry.action))}</span>
                <span class="audit-target">${escapeHtml(entry.target_name || '')}</span>
            </div>
            <span class="audit-time">${formatTimestamp(entry.created_at)}</span>
        </div>
    `).join('');
}


async function loadOnboardingPresets(serverId) {
    const container = document.getElementById('onboarding-presets-container');
    if (!container) return;

    const presets = [
        { id: 'community', name: 'Community', icon: '<i class="ph ph-users"></i>', desc: 'Welcome channel, rules, roles setup for new members' },
        { id: 'gaming', name: 'Gaming', icon: '<i class="ph ph-game-controller"></i>', desc: 'Game roles, LFG channel, voice channels setup' },
        { id: 'education', name: 'Education', icon: '<i class="ph ph-book-open"></i>', desc: 'Course channels, study groups, resources' },
        { id: 'business', name: 'Business', icon: '<i class="ph ph-briefcase"></i>', desc: 'Announcements, departments, project channels' },
        { id: 'open_source', name: 'Open Source', icon: '<i class="ph ph-code"></i>', desc: 'Contributing guide, issues channel, dev roles' },
    ];

    container.innerHTML = presets.map(p => `
        <div class="feature-preset-card" data-preset="${p.id}">
            <div class="feature-preset-icon">${p.icon}</div>
            <div class="feature-preset-info">
                <h4>${escapeHtml(p.name)}</h4>
                <p>${escapeHtml(p.desc)}</p>
            </div>
            <button class="btn btn-secondary btn-sm apply-preset-btn" data-preset-id="${p.id}" aria-label="Apply ${escapeAttribute(p.name)} preset">Apply</button>
        </div>
    `).join('');

    // Attach click handlers
    container.querySelectorAll('.apply-preset-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const presetId = btn.dataset.presetId;
            btn.disabled = true;
            btn.dataset.originalText = 'Apply';
            btn.innerHTML = window.renderSpinner('xs') + ' Applying...';
            try {
                const result = await PlexiAPI.applyOnboardingPreset(serverId, presetId);
                if (result.error) {
                    window.showToast('Failed to apply preset: ' + result.error.message, 'error');
                    btn.textContent = 'Apply';
                    btn.disabled = false;
                    return;
                }
                window.showToast(`${presets.find(p => p.id === presetId)?.name || 'Preset'} onboarding applied!`, 'success');
                btn.innerHTML = '<i class="ph ph-check"></i> Applied';
                btn.classList.remove('btn-secondary');
                btn.classList.add('btn-primary');
            } catch {
                window.showToast('Failed to apply preset', 'error');
                btn.textContent = 'Apply';
                btn.disabled = false;
            }
        });
    });
}

// This catalogue used to be built as a fresh 20-entry object on EVERY call —
// once per audit-log row, on every load. It is a module constant now, so the
// audit-log render no longer allocates a throwaway table per row.
const AUDIT_ACTION_LABELS = Object.freeze({
    'CHANNEL_CREATE': 'created channel',
    'CHANNEL_UPDATE': 'updated channel',
    'CHANNEL_DELETE': 'deleted channel',
    'MEMBER_JOIN': 'joined server',
    'MEMBER_LEAVE': 'left server',
    'MEMBER_KICK': 'kicked member',
    'MEMBER_BAN': 'banned member',
    'MEMBER_UNBAN': 'unbanned member',
    'ROLE_CREATE': 'created role',
    'ROLE_UPDATE': 'updated role',
    'ROLE_DELETE': 'deleted role',
    'INVITE_CREATE': 'created invite',
    'INVITE_DELETE': 'deleted invite',
    'SERVER_CREATE': 'created server',
    'SERVER_UPDATE': 'updated server',
    'SERVER_DELETE': 'deleted server',
    'OVERRIDE_CREATE': 'created permission override',
    'OVERRIDE_UPDATE': 'updated permission override',
    'OVERRIDE_DELETE': 'deleted permission override',
});

// Unknown action keys are server-controlled, so the derived-label memo is
// bounded: a hostile feed of unique actions can never grow it without limit.
// Only the pure string derivation is cached; the caller still runs every value
// through escapeHtml at the sink.
const AUDIT_LABEL_CACHE_LIMIT = 256;
const _auditLabelCache = new Map();
export const auditLabelStats = { computations: 0, hits: 0 };
export function resetAuditLabelStats() {
    auditLabelStats.computations = 0;
    auditLabelStats.hits = 0;
}
export function auditLabelCacheSize() { return _auditLabelCache.size; }

function formatAuditAction(action) {
    if (!action) return 'performed action';

    const actionKey = String(action).toUpperCase();
    if (Object.prototype.hasOwnProperty.call(AUDIT_ACTION_LABELS, actionKey)) {
        return AUDIT_ACTION_LABELS[actionKey];
    }
    if (_auditLabelCache.has(actionKey)) {
        auditLabelStats.hits += 1;
        return _auditLabelCache.get(actionKey);
    }
    auditLabelStats.computations += 1;
    const label = String(action).toLowerCase().replace(/_/g, ' ');
    if (_auditLabelCache.size >= AUDIT_LABEL_CACHE_LIMIT) _auditLabelCache.clear();
    _auditLabelCache.set(actionKey, label);
    return label;
}

/**
 * Cap for the shared server-activity map. This function is also the
 * window-global entry point the gateway dispatch calls with
 * attacker-influenced server ids, so a flood of distinct ids must not grow
 * the map without bound (the bound server-ui.js already enforced for its
 * own copy of this map). Re-marking refreshes recency (LRU); the stored
 * value is only boolean `true`, so eviction can never lose user data.
 */
const SERVER_ACTIVITY_CACHE_CAP = 512;

/** Drop every server-activity marker from the shared map (account-switch seam). */
function clearServerActivity() {
    serverActivity.clear();
}

/**
 * Mark a server as having unread activity
 * @param {string} serverId - Server ID
 * @param {boolean} hasActivity - Whether there is activity
 */
function markServerActivity(serverId, hasActivity) {
    if (!serverId) return;

    const id = String(serverId);
    if (hasActivity) {
        if (serverActivity.has(id)) {
            serverActivity.delete(id);
        } else if (serverActivity.size >= SERVER_ACTIVITY_CACHE_CAP) {
            const oldest = serverActivity.keys().next().value;
            if (oldest !== undefined) serverActivity.delete(oldest);
        }
        serverActivity.set(id, true);
    } else {
        serverActivity.delete(id);
    }
    
    const item = document.querySelector(`.server-item[data-server-id="${escapeCssSelector(id)}"]`);
    if (item) {
        if (hasActivity && !item.classList.contains('active')) {
            item.classList.add('has-activity');
            if (!item.querySelector('.activity-dot')) {
                const dot = document.createElement('div');
                dot.className = 'activity-dot';
                dot.setAttribute('role', 'img');
                dot.setAttribute('aria-label', 'Unread messages');
                item.appendChild(dot);
            }
        } else {
            item.classList.remove('has-activity');
            item.querySelector('.activity-dot')?.remove();
        }
    }
}

// ==================== Unread Counts ====================

// Expose to the classic-script callers (live-update.js resolves these through
// the bare global after an inbound gateway event).
window.loadServerInvites = loadServerInvites;
window.loadServerWebhooks = loadServerWebhooks;
window.loadServerBans = loadServerBans;

export {
  loadChannelSettings,
  loadServerEmoji,
  loadServerInvites,
  loadServerWebhooks,
  openWebhookSecretModal,
  renderServerWebhooksList,
  createServerWebhook,
  sendWebhookTestMessage,
  loadServerBans,
  loadServerAuditLog,
  loadOnboardingPresets,
  formatAuditAction,
  markServerActivity,
  clearServerActivity,
  SERVER_ACTIVITY_CACHE_CAP,
};
