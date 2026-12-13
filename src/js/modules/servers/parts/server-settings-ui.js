/**
 * The server-settings modal shell and tab wiring.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

import {
  createServerWebhook,
  loadChannelSettings,
  loadOnboardingPresets,
  loadServerAuditLog,
  loadServerBans,
  loadServerEmoji,
  loadServerInvites,
  loadServerWebhooks,
  sendWebhookTestMessage,
} from './server-settings-data.js';

import {
  deleteServer,
  updateServer,
} from './server-membership.js';

import {
  escapeCssSelector,
} from './server-join-ui.js';

import {
  loadServerAutomod,
  resetAutomodEditor,
  saveAutomodRule,
  updateAutomodConfigVisibility,
} from './server-automod.js';

import {
  loadServerBots,
  loadServerStickersForSettings,
  openRegexBuilder,
} from './server-extras.js';

import {
  loadServerRoles,
  openCreateRoleModal,
} from './server-roles.js';

import {
  flagFieldError,
  clearFieldError,
} from '../../../app/form-field-errors.js';

import {
  openModal,
  closeModal,
} from '../../../ui/modal.js';

import {
  applyServerSettingsTabSemantics,
  resolveServerSettingsTabIndex,
  selectServerSettingsTab,
} from './server-settings-tabs.js';

import {
  shouldReloadChannelSettings,
} from './channel-settings-draft.js';

import {
  didChannelSettingsSave,
} from './channel-settings-save.js';

/** True when the user asked the OS to minimise non-essential motion. */
function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const MAX_REACTIONS_MIN = 1;
const MAX_REACTIONS_MAX = 100;
const MAX_REACTIONS_DEFAULT = 20;
const MAX_REACTIONS_ERROR = 'Max reactions must be a whole number between 1 and 100.';

// The overview form advertises a 1-100 range for "Max Reactions per Message",
// but the submit path used `parseInt(value) || 20`: out-of-range, fractional or
// non-numeric input was silently replaced by the default (or passed through
// unchanged) with no inline feedback. Keep parsing in one place so the form
// can tell the user what is wrong instead of guessing what they meant.
function validateMaxReactions(rawValue) {
  const raw = String(rawValue ?? '').trim();
  if (raw === '') return { ok: true, value: MAX_REACTIONS_DEFAULT, error: '' };

  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(value) ||
      value < MAX_REACTIONS_MIN || value > MAX_REACTIONS_MAX) {
    return { ok: false, value: null, error: MAX_REACTIONS_ERROR };
  }
  return { ok: true, value, error: '' };
}

// The Channels tab is rebuilt from saved state on every entry, so remember
// the values it is currently showing. A later entry can then tell a real
// unsaved edit from a plain reload and ask before discarding it.
function markChannelSettingsLoaded(modal, serverId) {
    modal.dataset.channelsLoadedFor = String(serverId ?? '');
    modal.dataset.channelsSavedDefault = document.getElementById('default-channel-select')?.value || '';
    modal.dataset.channelsSavedSystem = document.getElementById('system-channel-select')?.value || '';
}

function openServerSettings(server) {
    // Create server settings modal if it doesn't exist
    let modal = document.getElementById('server-settings-modal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'server-settings-modal';
        modal.className = 'modal hidden';
        modal.innerHTML = `
            <div class="modal-overlay"></div>
            <div class="modal-content modal-large modal-fullscreen">
                <div class="server-settings-layout">
                    <aside class="server-settings-sidebar" aria-label="Server settings sidebar">
                        <div class="server-settings-header">
                            <h2 id="settings-server-name">Server Settings</h2>
                        </div>
                        <nav class="server-settings-nav" aria-label="Server settings">
                            <button class="settings-tab active" data-tab="overview" title="General server settings" aria-selected="true">Overview</button>
                            <button class="settings-tab" data-tab="channels" title="Channel settings" aria-selected="false">Channels</button>
                            <button class="settings-tab" data-tab="roles" title="Manage server roles" aria-selected="false">Roles</button>
                            <button class="settings-tab" data-tab="emoji" title="Manage custom emoji" aria-selected="false">Emoji</button>
                            <button class="settings-tab" data-tab="stickers" title="Manage stickers" aria-selected="false">Stickers</button>
                            <button class="settings-tab" data-tab="invites" title="View and manage invites" aria-selected="false">Invites</button><button class="settings-tab" data-tab="webhooks" title="Manage incoming webhooks" aria-selected="false">Webhooks</button>
<button class="settings-tab" data-tab="bots" title="Manage bots and applications" aria-selected="false">Bots</button>
<button class="settings-tab" data-tab="automod" title="Automatic moderation" aria-selected="false">AutoMod</button>
                            <button class="settings-tab" data-tab="moderation" title="Moderation settings" aria-selected="false">Moderation</button>
                            <button class="settings-tab" data-tab="audit-log" title="View server audit log" aria-selected="false">Audit Log</button>
                            <button class="settings-tab" data-tab="onboarding" title="Set up onboarding for new members" aria-selected="false">Onboarding</button>
                            <div class="settings-divider"></div>
                            <button class="settings-tab danger" data-tab="delete" title="Delete this server" aria-selected="false">Delete Server</button>
                        </nav>
                        <button class="close-settings-btn" data-close title="Close settings" aria-label="Close settings">
                            <i class="ph ph-x"></i>
                            ESC
                        </button>
                    </aside>
                    <div class="server-settings-main" role="region" aria-label="Server settings content" tabindex="-1">
                        <div class="settings-panel active" id="panel-overview">
                            <h2>Server Overview</h2>
                            <form id="server-settings-form">
                                <div class="settings-card">
                                    <div class="form-group">
                                        <label for="edit-server-name">Server Name</label>
                                        <input type="text" id="edit-server-name" required aria-required="true" minlength="2" maxlength="100" title="The name of your server">
                                    </div>
                                    <div class="form-group">
                                        <label for="edit-server-description">Description</label>
                                        <textarea id="edit-server-description" maxlength="1000" placeholder="What's your server about?" title="A brief description of your server"></textarea>
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label for="edit-server-verification">Verification Level</label>
                                            <select id="edit-server-verification" class="form-select">
                                                <option value="0">None</option>
                                                <option value="1">Low (Verified Email)</option>
                                                <option value="2">Medium (Registered > 5m)</option>
                                                <option value="3">High (Member > 10m)</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label for="edit-server-notifications">Default Notifications</label>
                                            <select id="edit-server-notifications" class="form-select">
                                                <option value="0">All Messages</option>
                                                <option value="1">Mentions Only</option>
                                                <option value="2">Nothing</option>
                                            </select>
                                        </div>
                                    </div>
                                    <div class="form-group mt-md">
                                        <label for="edit-server-max-reactions">Max Reactions per Message</label>
                                        <input type="number" id="edit-server-max-reactions" class="form-input" min="1" max="100" title="Maximum number of unique emoji reactions allowed on a single message">
                                        <p class="settings-hint">Maximum number of unique emoji reactions allowed on a single message (1-100).</p>
                                    </div>
                                </div>
                                <div class="settings-card">
                                    <h3>Server Icon</h3>
                                    <div class="server-icon-upload">
                                        <div class="server-icon-preview" id="server-icon-preview"></div>
                                        <input type="file" id="server-icon-input" accept="image/*" aria-label="Server icon" hidden>
                                        <button type="button" class="btn btn-secondary" id="change-server-icon-btn" title="Upload a new server icon">Change Icon</button>
                                    </div>
                                </div>
                                <div class="error-message" id="server-settings-error"></div>
                                <div class="form-actions">
                                    <button type="submit" class="btn btn-primary" id="save-server-settings-btn">Save Changes</button>
                                </div>
                            </form>
                        </div>
                        <div class="settings-panel" id="panel-channels">
                            <h2>Channel Settings</h2>
                            <p class="settings-description">Configure default channels and channel behavior.</p>
                            <div class="settings-card">
                                <h3>Default Channel</h3>
                                <p class="settings-hint">The channel new members see when they join.</p>
                                <div class="form-group">
                                    <label for="default-channel-select">Default Channel</label>
                                    <select id="default-channel-select" class="form-select">
                                        <option value="">Loading channels...</option>
                                    </select>
                                </div>
                            </div>
                            <div class="settings-card">
                                <h3>System Messages Channel</h3>
                                <p class="settings-hint">Where system messages like welcome messages are sent.</p>
                                <div class="form-group">
                                    <label for="system-channel-select">System Messages Channel</label>
                                    <select id="system-channel-select" class="form-select">
                                        <option value="">None</option>
                                    </select>
                                </div>
                            </div>
                            <div class="form-actions">
                                <button type="button" class="btn btn-primary" id="save-channel-settings-btn">Save Channel Settings</button>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-roles">
                            <h2>Roles</h2>
                            <p class="settings-description">Roles define permissions and can be assigned to members.</p>
                            <div class="roles-header">
                                <button class="btn btn-primary" id="create-role-btn" title="Create a new role">Create Role</button>
                            </div>
                            <div class="roles-list" id="roles-list"></div>
                        </div>
                        <div class="settings-panel" id="panel-emoji">
                            <h2>Custom Emoji</h2>
                            <p class="settings-description">Upload and manage custom emoji for your server.</p>
                            <div class="emoji-upload-section">
                                <input type="file" id="emoji-upload-input" accept="image/png,image/gif,image/jpeg,image/webp" hidden multiple>
                                <button class="btn btn-primary" id="upload-emoji-btn">
                                    <i class="ph ph-plus"></i>
                                    Upload Emoji
                                </button>
                                <span class="emoji-limit-hint" id="emoji-limit-hint" role="status" aria-live="polite" aria-label="0 / 50 slots used">0 / 50 slots used</span>
                            </div>
                            <div class="error-message" id="emoji-upload-error" role="alert" aria-live="assertive"></div>
                            <div class="emoji-list" id="server-emoji-list">
                                ${renderMenuLoading('Loading emoji...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-stickers">
                            <h2>Stickers</h2>
                            <p class="settings-description">Upload and manage stickers for your server.</p>
                            <div class="emoji-upload-section">
                                <input type="file" id="sticker-upload-input" accept="image/png,image/apng,application/json" hidden multiple>
                                <button class="btn btn-primary" id="upload-sticker-btn">
                                    <i class="ph ph-plus"></i>
                                    Upload Sticker
                                </button>
                                <span class="emoji-limit-hint" id="sticker-limit-hint" role="status" aria-live="polite" aria-label="0 / 50 slots used">0 / 50 slots used</span>
                            </div>
                            <div class="error-message" id="sticker-upload-error" role="alert" aria-live="assertive"></div>
                            <div class="emoji-list" id="server-sticker-list">
                                ${renderMenuLoading('Loading stickers...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-invites">
                            <h2>Invites</h2>
                            <p class="settings-description">Manage active invites to your server.</p>
                            <div class="invites-list" id="server-invites-list" aria-live="polite">
                                ${renderMenuLoading('Loading invites...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-webhooks">
                            <h2>Webhooks</h2>
                            <p class="settings-description">Create, manage, and test incoming webhooks for channels in this server.</p>

                            <div class="settings-card">
                                <h3>Create Webhook</h3>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="webhook-channel-select">Channel</label>
                                        <select id="webhook-channel-select" class="form-select">
                                            <option value="">Select a channel...</option>
                                        </select>
                                    </div>
                                    <div class="form-group">
                                        <label for="webhook-name-input">Name</label>
                                        <input id="webhook-name-input" type="text" maxlength="80" class="form-input" placeholder="Build Bot">
                                    </div>
                                </div>
                                <div class="form-group">
                                    <label for="webhook-avatar-input">Avatar URL (optional)</label>
                                    <input id="webhook-avatar-input" type="url" class="form-input" placeholder="https://example.com/avatar.png">
                                </div>
                                <div class="form-group">
                                    <label class="checkbox-label"><input id="webhook-require-signed-input" type="checkbox"> Require signed deliveries (reject unsigned executions even with a valid token)</label>
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-primary" id="create-webhook-btn">Create Webhook</button>
                                </div>
                                <div id="webhook-create-result" class="settings-hint" role="status" aria-live="polite"></div>
                                <div id="webhook-create-error" class="error-message" aria-live="polite"></div>
                            </div>

                            <div class="settings-card">
                                <h3>Existing Webhooks</h3>
                                <div id="server-webhooks-list" class="webhooks-list">
                                    ${renderMenuLoading('Loading webhooks...')}
                                </div>
                            </div>

                            <div class="settings-card">
                                <h3>Test Execute</h3>
                                <p class="settings-hint">Use a webhook ID and token to send a test message.</p>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="webhook-test-id">Webhook ID</label>
                                        <input id="webhook-test-id" type="text" class="form-input" placeholder="123456789012345678" aria-describedby="webhook-test-id-error">
                                        <div id="webhook-test-id-error" class="error-message field-error" role="alert" aria-live="assertive"></div>
                                    </div>
                                    <div class="form-group">
                                        <label for="webhook-test-token">Webhook Token</label>
                                        <input id="webhook-test-token" type="text" class="form-input" placeholder="webhook.123... or secret" aria-describedby="webhook-test-token-error">
                                        <div id="webhook-test-token-error" class="error-message field-error" role="alert" aria-live="assertive"></div>
                                    </div>
                                </div>
                                <div class="form-group">
                                    <label for="webhook-test-content">Message Content</label>
                                    <input id="webhook-test-content" type="text" class="form-input" maxlength="2000" placeholder="Hello from webhook test">
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-secondary" id="send-webhook-test-btn">Send Test Message</button>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-bots">
                            <h2>Bots</h2>
                            <p class="settings-description">Manage bots and applications approved for this server.</p>

                            <div class="settings-card">
                                <h3>Approved Bots</h3>
                                <div id="server-bots-list" class="bots-list">
                                    ${renderMenuLoading('Loading bots...')}
                                </div>
                            </div>

                            <div class="settings-card">
                                <h3>Request a Bot</h3>
                                <p class="settings-hint">Request an admin to approve a new bot for this server.</p>
                                <div class="form-row">
                                    <div class="form-group">
                                        <label for="bot-request-app-select">Application</label>
                                        <select id="bot-request-app-select" class="form-select">
                                            <option value="">Select an application...</option>
                                        </select>
                                        <small id="bot-request-app-error" class="field-error" role="alert" aria-live="assertive"></small>
                                    </div>
                                    <div class="form-group">
                                        <label for="bot-request-reason">Reason (optional)</label>
                                        <input id="bot-request-reason" type="text" class="form-input" maxlength="500" placeholder="Why should this bot be added?">
                                    </div>
                                </div>
                                <div class="form-actions">
                                    <button type="button" class="btn btn-primary" id="request-bot-btn">Request Bot</button>
                                </div>
                                <div id="bot-request-result" class="settings-hint" role="status" aria-live="polite"></div>
                            </div>

                            <div class="settings-card">
                                <h3>Pending Requests</h3>
                                <div id="server-bot-requests-list" class="bots-list">
                                    <div class="empty-state">No pending requests.</div>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-automod">
                            <h2>AutoMod</h2>
                            <p class="settings-description">Automatically moderate content in your server with configurable filters, spam detection, and AI moderation.</p>
                            
                            <div class="automod-header">
                                <button class="btn btn-primary" id="create-automod-rule-btn">Add Rule</button>
                            </div>

                            <div class="settings-card">
                                <h3>Active Rules</h3>
                                <div class="automod-rules-list" id="automod-rules-list">
                                    ${renderMenuLoading('Loading rules...')}
                                </div>
                            </div>

                            <div id="automod-editor-section" class="hidden">
                                <div class="settings-divider"></div>
                                <h3 id="automod-editor-title">Create Rule</h3>
                                <div class="settings-card">
                                    <div class="form-group">
                                        <label for="automod-rule-name">Rule Name</label>
                                        <input type="text" id="automod-rule-name" placeholder="e.g., Slur Filter" class="form-input">
                                        <div id="automod-rule-name-error" class="error-message" aria-live="polite"></div>
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label for="automod-rule-type">Rule Type</label>
                                            <select id="automod-rule-type" class="form-select">
                                                <option value="keyword">Keyword Filter</option>
                                                <option value="regex">Regex Filter (Safe)</option>
                                                <option value="message_spam">Message Spam</option>
                                                <option value="mention_spam">Mention Spam</option>
                                                <option value="invite_links">Invite Links</option>
                                                <option value="external_links">External Links</option>
                                                <option value="caps_percentage">Caps Percentage</option>
                                                <option value="mass_emoji">Mass Emoji</option>
                                                <option value="repeated_chars">Repeated Characters</option>
                                                <option value="ai_moderation">AI Moderation</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-rule-priority">Priority</label>
                                            <input type="number" id="automod-rule-priority" value="0" min="0" max="100" class="form-input">
                                            <div id="automod-priority-error" class="error-message" aria-live="polite"></div>
                                        </div>
                                    </div>
                                    
                                    <div id="automod-config-keyword" class="automod-config-sub">
                                        <div class="form-group">
                                            <label for="automod-keywords">Keywords (comma separated)</label>
                                            <textarea id="automod-keywords" rows="3" class="form-input" placeholder="spam, ad, badword"></textarea>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-keyword-case"> Case Sensitive
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-keyword-whole" checked> Whole Word
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-regex" class="automod-config-sub hidden">
                                        <div class="form-group">
                                            <label for="automod-regex">Regex Patterns (one per line)</label>
                                            <textarea id="automod-regex" rows="3" class="form-input" placeholder="n[i1l]g..."></textarea>
                                            <p class="settings-hint">Using google-re2: Safe from ReDoS attacks.</p>
                                            <button type="button" class="btn btn-secondary btn-sm" style="margin-top: 5px;" id="open-regex-builder-btn">Regex Tester</button>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-regex-case"> Case Sensitive
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-regex-multiline"> Multiline
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-message-spam" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-spam-max-messages">Max Messages</label>
                                                <input type="number" id="automod-spam-max-messages" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-spam-window-seconds">Window Seconds</label>
                                                <input type="number" id="automod-spam-window-seconds" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-spam-duplicate-threshold">Duplicate Threshold</label>
                                                <input type="number" id="automod-spam-duplicate-threshold" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-spam-similarity-threshold">Similarity Threshold</label>
                                                <input type="number" id="automod-spam-similarity-threshold" class="form-input" min="0" max="1" step="0.01">
                                            </div>
                                        </div>
                                    </div>

                                    <div id="automod-config-mention-spam" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-mention-max-users">Max User Mentions</label>
                                                <input type="number" id="automod-mention-max-users" class="form-input" min="0">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-mention-max-roles">Max Role Mentions</label>
                                                <input type="number" id="automod-mention-max-roles" class="form-input" min="0">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-mention-max-total">Max Total Mentions</label>
                                                <input type="number" id="automod-mention-max-total" class="form-input" min="0">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-mention-block-everyone"> Block @everyone/@here
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-mention-unique-only"> Count Unique Only
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-invite-links" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-invite-block-all"> Block All Invites
                                            </label>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-invite-allowed-codes">Allowed Codes (comma separated)</label>
                                            <input type="text" id="automod-invite-allowed-codes" class="form-input" placeholder="abc123, def456">
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-invite-code-length">Code Length</label>
                                                <input type="number" id="automod-invite-code-length" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-invite-pattern">Custom Regex Pattern</label>
                                                <input type="text" id="automod-invite-pattern" class="form-input" placeholder="\\b([a-zA-Z0-9]{8})\\b">
                                            </div>
                                        </div>
                                    </div>

                                    <div id="automod-config-external-links" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-external-mode">Mode</label>
                                                <select id="automod-external-mode" class="form-select">
                                                    <option value="blacklist">Blacklist</option>
                                                    <option value="whitelist">Whitelist</option>
                                                </select>
                                            </div>
                                            <div class="form-group">
                                                <label class="checkbox-label" style="margin-top: 28px;">
                                                    <input type="checkbox" id="automod-external-block-all"> Block All Links
                                                </label>
                                            </div>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-external-whitelist">Whitelist Domains (comma separated)</label>
                                            <input type="text" id="automod-external-whitelist" class="form-input" placeholder="example.com, trusted.site">
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-external-blacklist">Blacklist Domains (comma separated)</label>
                                            <input type="text" id="automod-external-blacklist" class="form-input" placeholder="spam.com, bad.site">
                                        </div>
                                    </div>

                                    <div id="automod-config-caps" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-caps-max-percentage">Max Percentage</label>
                                                <input type="number" id="automod-caps-max-percentage" class="form-input" min="0" max="100" step="0.1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-caps-min-length">Min Length</label>
                                                <input type="number" id="automod-caps-min-length" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-caps-ignore-commands"> Ignore Commands
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-emoji" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-emoji-max-count">Max Emoji</label>
                                                <input type="number" id="automod-emoji-max-count" class="form-input" min="1">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-emoji-max-percentage">Max Percentage</label>
                                                <input type="number" id="automod-emoji-max-percentage" class="form-input" min="0" max="100" step="0.1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-emoji-min-length">Min Length</label>
                                                <input type="number" id="automod-emoji-min-length" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-emoji-count-custom"> Count Custom Emoji
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-emoji-count-unicode"> Count Unicode Emoji
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-repeated" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-repeated-max-repeats">Max Repeats</label>
                                                <input type="number" id="automod-repeated-max-repeats" class="form-input" min="2">
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-repeated-min-occurrences">Min Occurrences</label>
                                                <input type="number" id="automod-repeated-min-occurrences" class="form-input" min="1">
                                            </div>
                                        </div>
                                        <div class="form-row">
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-repeated-ignore-whitespace"> Ignore Whitespace
                                            </label>
                                            <label class="checkbox-label">
                                                <input type="checkbox" id="automod-repeated-ignore-numbers"> Ignore Numbers
                                            </label>
                                        </div>
                                    </div>

                                    <div id="automod-config-ai" class="automod-config-sub hidden">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-ai-backend">AI Backend</label>
                                                <select id="automod-ai-backend" class="form-select">
                                                    <option value="shieldstral">Shieldstral</option>
                                                    <option value="openai">OpenAI</option>
                                                    <option value="perspective">Perspective</option>
                                                    <option value="custom">Custom</option>
                                                </select>
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-ai-score-threshold">Score Threshold</label>
                                                <input type="number" id="automod-ai-score-threshold" class="form-input" min="0" max="1" step="0.01">
                                            </div>
                                        </div>
                                        <div class="form-group">
                                            <label for="automod-ai-categories">Categories (comma separated)</label>
                                            <input type="text" id="automod-ai-categories" class="form-input" placeholder="hate, violence, sexual">
                                        </div>
                                    </div>

                                    <div class="form-group" style="margin-top: 15px;">
                                        <label for="automod-rule-severity">Severity</label>
                                        <select id="automod-rule-severity" class="form-select">
                                            <option value="low">Low</option>
                                            <option value="medium" selected>Medium</option>
                                            <option value="high">High</option>
                                            <option value="critical">Critical</option>
                                        </select>
                                    </div>

                                    <div class="form-group">
                                        <label id="automod-applied-roles-label">Applied Roles</label>
                                        <div id="automod-applied-roles-list" class="checkbox-group role-selector-list" role="group" aria-labelledby="automod-applied-roles-label">
                                            <!-- Dynamically populated -->
                                        </div>
                                        <p class="settings-hint">Select which roles this rule applies to. If none selected, applies to everyone (including owners/admins unless exempt).</p>
                                    </div>

                                    <div class="form-group">
                                        <label id="automod-actions-label">Actions</label>
                                        <div class="checkbox-group" role="group" aria-labelledby="automod-actions-label">
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="delete_message" checked> Delete Message</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="alert_moderators" checked> Alert Moderators</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="timeout_user" id="automod-action-timeout-check"> Timeout User</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="kick_user"> Kick User</label>
                                            <label class="checkbox-label"><input type="checkbox" class="automod-action-check" value="ban_user"> Ban User</label>
                                        </div>
                                    </div>

                                    <div id="automod-timeout-config" class="settings-card sub-card hidden" style="margin-top: 10px; background: var(--bg-tertiary);">
                                        <div class="form-row">
                                            <div class="form-group">
                                                <label for="automod-timeout-duration">Duration (seconds)</label>
                                                <input type="number" id="automod-timeout-duration" class="form-input" value="300" min="60">
                                                <div id="automod-timeout-error" class="error-message" aria-live="polite"></div>
                                                <p class="settings-hint">Default: 5 minutes (300s)</p>
                                            </div>
                                            <div class="form-group">
                                                <label for="automod-timeout-reason">Timeout Reason</label>
                                                <input type="text" id="automod-timeout-reason" class="form-input" placeholder="e.g., Spamming">
                                            </div>
                                        </div>
                                    </div>

                                    <div class="form-row">
                                        <label class="checkbox-label">
                                            <input type="checkbox" id="automod-rule-enabled" checked> Rule Enabled
                                        </label>
                                        <label class="checkbox-label">
                                            <input type="checkbox" id="automod-rule-check-all"> Continue checking after match
                                        </label>
                                    </div>

                                    <div class="form-actions">
                                        <button type="button" class="btn btn-secondary" id="cancel-automod-rule-btn">Cancel</button>
                                        <button type="button" class="btn btn-primary" id="save-automod-rule-btn">Save Rule</button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="settings-panel" id="panel-moderation">
                            <h2>Moderation</h2>
                            <div class="settings-card">
                                <h3>Banned Users</h3>
                                <p class="settings-description">View and manage banned users.</p>
                                <div class="bans-list" id="bans-list">
                                    ${renderMenuLoading('Loading bans...')}
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-audit-log">
                            <h2>Audit Log</h2>
                            <p class="settings-description">View recent actions taken in your server.</p>
                            <div class="audit-log-list" id="audit-log-list" tabindex="0" role="region" aria-label="Audit log">
                                ${renderMenuLoading('Loading audit log...')}
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-onboarding">
                            <h2>Onboarding</h2>
                            <p class="settings-description">Set up onboarding steps for new members joining your server.</p>
                            <div id="onboarding-panel-content">
                                <div class="settings-card">
                                    <h3>Quick Setup</h3>
                                    <p class="settings-hint">Choose a preset to quickly configure onboarding for your server type.</p>
                                    <div id="onboarding-presets-container" class="feature-presets-grid"></div>
                                </div>
                            </div>
                        </div>
                        <div class="settings-panel" id="panel-delete">
                            <h2>Delete Server</h2>
                            <div class="danger-zone">
                                <p>Deleting a server is permanent and cannot be undone. All channels, messages, and data will be lost.</p>
                                <button class="btn btn-danger" id="confirm-delete-server-btn" title="Permanently delete this server">Delete Server</button>
                            </div>
                        </div>
                    </main>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Expose the rail as a labelled ARIA tab widget. aria-selected alone
        // leaves assistive tech with a list of buttons and no selected state.
        applyServerSettingsTabSemantics({
            tablist: modal.querySelector('.server-settings-nav'),
            tabs: [...modal.querySelectorAll('.settings-tab')],
            panels: [...modal.querySelectorAll('.settings-panel')],
            dividers: [...modal.querySelectorAll('.settings-divider')],
        });
        
        // Setup event handlers
        modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('server-settings-modal'));
        modal.querySelectorAll('[data-close]').forEach(btn => {
            btn.addEventListener('click', () => closeModal('server-settings-modal'));
        });
        
        // ESC key to close
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
                closeModal('server-settings-modal');
            }
        });
        
        // Tab switching
        modal.querySelectorAll('.settings-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                selectServerSettingsTab({
                    tabs: [...modal.querySelectorAll('.settings-tab')],
                    panels: [...modal.querySelectorAll('.settings-panel')],
                    selected: tab,
                });
                
                const serverId = modal.dataset.serverId;
                if (tab.dataset.tab === 'channels') {
                    // Re-entering rebuilds both selects from the saved server
                    // state. Ask before throwing away edits made since the
                    // last load; a declined warning skips the reload so the
                    // draft stays on screen.
                    const shouldReload = shouldReloadChannelSettings({
                        loaded: modal.dataset.channelsLoadedFor === String(serverId),
                        currentDefaultId: document.getElementById('default-channel-select')?.value,
                        currentSystemId: document.getElementById('system-channel-select')?.value,
                        savedDefaultId: modal.dataset.channelsSavedDefault,
                        savedSystemId: modal.dataset.channelsSavedSystem,
                        // Wrap so the browser method keeps its window receiver.
                        confirmer: (message) => window.confirm(message),
                    });
                    if (shouldReload) {
                        loadChannelSettings(serverId);
                        markChannelSettingsLoaded(modal, serverId);
                    }
                } else if (tab.dataset.tab === 'roles') {
                    loadServerRoles(serverId);
                } else if (tab.dataset.tab === 'emoji') {
                    loadServerEmoji(serverId);
                } else if (tab.dataset.tab === 'stickers') {
                    loadServerStickersForSettings(serverId);
                } else if (tab.dataset.tab === 'invites') {
                    loadServerInvites(serverId);
                } else if (tab.dataset.tab === 'webhooks') {
                    loadServerWebhooks(serverId);
                } else if (tab.dataset.tab === 'bots') {
                    loadServerBots(serverId);
                } else if (tab.dataset.tab === 'automod') {
                    loadServerAutomod(serverId);
                } else if (tab.dataset.tab === 'moderation') {
                    loadServerBans(serverId);
                } else if (tab.dataset.tab === 'audit-log') {
                    loadServerAuditLog(serverId);
                } else if (tab.dataset.tab === 'onboarding') {
                    loadOnboardingPresets(serverId);
                }
            });
        });
        
        // ARIA tabs keyboard model: one Tab stop, arrows / Home / End move
        // focus and activate the target tab through the shared click path.
        modal.querySelectorAll('.settings-tab').forEach(tab => {
            tab.addEventListener('keydown', (event) => {
                const tabs = [...modal.querySelectorAll('.settings-tab')];
                const index = tabs.indexOf(document.activeElement);
                if (index === -1) return;
                const next = resolveServerSettingsTabIndex({
                    count: tabs.length,
                    current: index,
                    key: event.key,
                });
                if (next === -1) return;
                event.preventDefault();
                tabs[next].focus();
                tabs[next].click();
            });
        });

        modal.querySelector('#server-settings-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const saveBtn = document.getElementById('save-server-settings-btn');
            // Enter in a field (or a double click) dispatches submit even while
            // the button is disabled, so the disabled state alone is not a
            // guard: a second write could start and its slower response could
            // overwrite the newer values.
            if (saveBtn?.disabled) return;
            const serverId = modal.dataset.serverId;
            const name = document.getElementById('edit-server-name').value.trim();
            const description = document.getElementById('edit-server-description').value.trim();
            const verificationLevel = parseInt(document.getElementById('edit-server-verification').value);
            const defaultNotifications = parseInt(document.getElementById('edit-server-notifications').value);
            const rawMaxReactions = document.getElementById('edit-server-max-reactions').value;
            const error = document.getElementById('server-settings-error');
            
            clearFieldError('edit-server-name', 'server-settings-error');
            clearFieldError('edit-server-max-reactions', 'server-settings-error');
            if (!name) {
                flagFieldError('edit-server-name', 'server-settings-error', 'Server name is required');
                return;
            }

            const maxReactionsValidation = validateMaxReactions(rawMaxReactions);
            if (!maxReactionsValidation.ok) {
                flagFieldError('edit-server-max-reactions', 'server-settings-error', maxReactionsValidation.error);
                return;
            }
            const maxReactions = maxReactionsValidation.value;

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.setAttribute('aria-busy', 'true');
            }
            try {
                const result = await updateServer(serverId, { 
                    name, 
                    description: description || null,
                    verification_level: verificationLevel,
                    default_message_notifications: defaultNotifications,
                    max_reactions_per_message: maxReactions
                });
                if (result) {
                    window.showToast('Server settings saved', 'success');
                }
            } catch (err) {
                // request() throws on a transport failure; updateServer only
                // reports resolved {error} responses, so an uncaught rejection
                // left the user with no feedback at all.
                const reason = typeof err?.message === 'string' ? err.message.trim() : '';
                const message = 'Failed to save server settings: ' + (reason || 'request failed');
                if (error) {
                    error.textContent = message;
                    error.setAttribute('role', 'alert');
                    error.setAttribute('aria-live', 'assertive');
                }
                window.showToast(message, 'error');
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.removeAttribute('aria-busy');
                }
            }
        });
        
        modal.querySelector('#create-role-btn').addEventListener('click', () => {
            openCreateRoleModal(modal.dataset.serverId);
        });
        
        modal.querySelector('#confirm-delete-server-btn').addEventListener('click', async () => {
            const result = await deleteServer(modal.dataset.serverId);
            if (result?.error) {
                window.showToast('Failed to delete server: ' + (result.error.message || 'request failed'), 'error');
                return;
            }
            closeModal('server-settings-modal');
        });
        
        // Server icon upload
        const iconInput = modal.querySelector('#server-icon-input');
        const changeIconBtn = modal.querySelector('#change-server-icon-btn');
        changeIconBtn?.addEventListener('click', () => iconInput?.click());
        iconInput?.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            if (file.size > 5 * 1024 * 1024) {
                window.showToast('Icon must be less than 5MB', 'error');
                iconInput.value = '';
                return;
            }

            const serverId = modal.dataset.serverId;
            // Keep the change control out of the activation path while the
            // upload is in flight; every outcome releases it below.
            if (changeIconBtn) changeIconBtn.disabled = true;
            try {
                const result = await PlexiAPI.uploadServerIcon(serverId, file);
                if (result.error) {
                    window.showToast('Failed to upload icon: ' + (result.error.message || 'request failed'), 'error');
                } else {
                    window.showToast('Server icon updated!', 'success');
                    const cacheBust = Date.now();
                    // Update sidebar icon
                    const sidebarItem = document.querySelector(`.server-item[data-server-id="${escapeCssSelector(serverId)}"]`);
                    if (sidebarItem) {
                        loadServerIconByServerId(sidebarItem, serverId, cacheBust);
                    }
                    // Update preview in modal
                    const preview = document.getElementById('server-icon-preview');
                    if (preview) {
                        loadServerIconByServerId(preview, serverId, cacheBust);
                    }
                    // Update global state after a short delay to ensure DB sync
                    setTimeout(() => window.loadServers(), 500);
                }
            } catch (err) {
                // request() throws on a transport failure (it only resolves to
                // {error} for HTTP responses). A bare rejection left the user
                // with no announced reason; mirror the avatar flow and append
                // the underlying cause to the same assertive error toast.
                const reason = typeof err?.message === 'string' ? err.message.trim() : '';
                window.showToast('Failed to upload icon: ' + (reason || 'request failed'), 'error');
            } finally {
                if (changeIconBtn) changeIconBtn.disabled = false;
                iconInput.value = '';
            }
        });

        // Channel settings save button
        modal.querySelector('#save-channel-settings-btn')?.addEventListener('click', async () => {
            const saveBtn = modal.querySelector('#save-channel-settings-btn');
            // Mirror the Overview guard: a double click (or a programmatic
            // dispatch while disabled) must not start a second write whose
            // slower response could overwrite the newer values / baseline.
            if (saveBtn?.disabled) return;
            const serverId = modal.dataset.serverId;
            const defaultChannelId = document.getElementById('default-channel-select')?.value || null;
            const systemChannelId = document.getElementById('system-channel-select')?.value || '';

            const payload = {
                default_channel_id: defaultChannelId ? String(defaultChannelId) : null
            };
            // "0" is the server-side sentinel that clears the system channel;
            // an empty select value means "None".
            payload.system_channel_id = systemChannelId ? String(systemChannelId) : '0';

            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.setAttribute('aria-busy', 'true');
            }
            try {
                const result = await updateServer(serverId, payload);
                // updateServer resolves to {error} for a refused save; the old
                // `if (result)` toasted success anyway and dropped the saved
                // baseline, so the rejected values looked saved until the next
                // tab entry silently reloaded them.
                if (didChannelSettingsSave(result)) {
                    window.showToast('Channel settings saved', 'success');
                    // The saved values are the new baseline; force the next
                    // entry to reload instead of treating them as a draft.
                    delete modal.dataset.channelsLoadedFor;
                } else {
                    window.showToast('Failed to save channel settings: ' + (result?.error?.message || 'request failed'), 'error');
                }
            } catch (err) {
                // request() throws on a transport failure; without this the
                // click handler rejected and the user saw no feedback at all.
                const reason = typeof err?.message === 'string' ? err.message.trim() : '';
                window.showToast('Failed to save channel settings: ' + (reason || 'request failed'), 'error');
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.removeAttribute('aria-busy');
                }
            }
        });
        
        // Emoji upload button
        const emojiInput = modal.querySelector('#emoji-upload-input');
        modal.querySelector('#upload-emoji-btn')?.addEventListener('click', () => emojiInput?.click());
        emojiInput?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            if (!files.length) return;
            clearFieldError('emoji-upload-input', 'emoji-upload-error');
            
            const serverId = modal.dataset.serverId;
            for (const file of files) {
                if (file.size > 256 * 1024) {
                    const message = `${file.name} is too large (max 256KB)`;
                    flagFieldError('emoji-upload-input', 'emoji-upload-error', message);
                    // The picker input is visually hidden; focus the visible
                    // control that opened it so keyboard users land on the
                    // failing field's proxy.
                    modal.querySelector('#upload-emoji-btn')?.focus();
                    window.showToast(message, 'error');
                    continue;
                }
                
                // Get emoji name from filename (without extension)
                const name = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 32);
                
                const result = await PlexiAPI.createEmoji(serverId, name, file);
                if (result.error) {
                    // A toast alone is transient and not associated with the
                    // picker. Mirror the size check above: flag the hidden
                    // input, link + announce the inline error and focus the
                    // visible button that proxies it.
                    const message = `Failed to upload ${file.name}: ${result.error.message || 'request failed'}`;
                    flagFieldError('emoji-upload-input', 'emoji-upload-error', message);
                    modal.querySelector('#upload-emoji-btn')?.focus();
                    window.showToast(message, 'error');
                } else {
                    window.showToast(`Emoji :${name}: uploaded!`, 'success');
                }
            }
            emojiInput.value = '';
            loadServerEmoji(serverId);
        });

        // Sticker upload button
        const stickerInput = modal.querySelector('#sticker-upload-input');
        modal.querySelector('#upload-sticker-btn')?.addEventListener('click', () => stickerInput?.click());
        stickerInput?.addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            if (!files.length) return;
            clearFieldError('sticker-upload-input', 'sticker-upload-error');
            
            const serverId = modal.dataset.serverId;
            for (const file of files) {
                if (file.size > 512 * 1024) {
                    const message = `${file.name} is too large (max 512KB)`;
                    flagFieldError('sticker-upload-input', 'sticker-upload-error', message);
                    // The picker input is visually hidden; focus the visible
                    // control that opened it so keyboard users land on the
                    // failing field's proxy.
                    modal.querySelector('#upload-sticker-btn')?.focus();
                    window.showToast(message, 'error');
                    continue;
                }
                
                // Get sticker name from filename (without extension)
                const name = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 30);
                
                const result = await PlexiAPI.createSticker(serverId, name, file);
                if (result.error) {
                    // Mirror the emoji upload: a toast alone is transient and
                    // not associated with the picker, so flag the hidden input,
                    // link + announce the inline error and focus the visible
                    // button that proxies it.
                    const message = `Failed to upload ${file.name}: ${result.error.message || 'request failed'}`;
                    flagFieldError('sticker-upload-input', 'sticker-upload-error', message);
                    modal.querySelector('#upload-sticker-btn')?.focus();
                    window.showToast(message, 'error');
                } else {
                    window.showToast(`Sticker ${name} uploaded!`, 'success');
                }
            }
            stickerInput.value = '';
            loadServerStickersForSettings(serverId);
        });

        modal.querySelector('#create-webhook-btn')?.addEventListener('click', async () => {
            const serverId = modal.dataset.serverId;
            await createServerWebhook(serverId);
        });

        modal.querySelector('#send-webhook-test-btn')?.addEventListener('click', async () => {
            await sendWebhookTestMessage();
        });
    }
    
    // Populate form with current values
    modal.dataset.serverId = server.id;
    document.getElementById('edit-server-name').value = server.name;
    document.getElementById('edit-server-description').value = server.description || '';
    document.getElementById('edit-server-verification').value = server.verification_level || 0;
    document.getElementById('edit-server-notifications').value = server.default_message_notifications || 0;
    document.getElementById('server-settings-error').textContent = '';
    clearFieldError('edit-server-name', 'server-settings-error');
    clearFieldError('edit-server-max-reactions', 'server-settings-error');
    // The reused modal keeps its hidden emoji/sticker pickers across
    // sessions: a failed upload in the previous visit flagged them
    // aria-invalid against their inline errors, and a fresh pick alone
    // would clear that -- reopening (possibly for another server) must
    // not resurface the stale message when the user returns to the tab.
    clearFieldError('emoji-upload-input', 'emoji-upload-error');
    clearFieldError('sticker-upload-input', 'sticker-upload-error');
    // Same stale-flag leak for the remaining flagged sub-forms of the
    // reused modal: webhook create/test and the bot-request form only
    // cleared on a fresh submit, and their tab loaders rebuild the
    // selects programmatically (no input/change to clear the flag).
    // The AutoMod editor likewise kept a failed save's flags -- and its
    // draft values -- across sessions; resetAutomodEditor clears all
    // three flagged fields and hides the editor.
    clearFieldError('webhook-channel-select', 'webhook-create-error');
    clearFieldError('webhook-name-input', 'webhook-create-error');
    clearFieldError('webhook-test-id', 'webhook-test-id-error');
    clearFieldError('webhook-test-token', 'webhook-test-token-error');
    clearFieldError('bot-request-app-select', 'bot-request-app-error');
    // The sibling status copy of those same sub-forms is written on every
    // attempt (bot-request-result takes error/could-not-determine/success
    // text; webhook-create-result takes the created text) and neither tab
    // loader clears it, so it resurfaced on reopen -- possibly for another
    // server -- even with the field flags above cleared.
    document.getElementById('webhook-create-result').textContent = '';
    document.getElementById('bot-request-result').textContent = '';
    resetAutomodEditor();

    // Hide tabs based on permissions
    const serverId = server.id;
    const isOwner = String(server.owner_id) === String(AppState.currentUser?.id);
    
    const tabs = {
        'overview': isOwner || window.hasPermission(serverId, 'server.manage'),
        'channels': isOwner || window.hasPermission(serverId, 'channels.manage'),
        'roles': isOwner || window.hasPermission(serverId, 'roles.manage'),
        'emoji': isOwner || window.hasPermission(serverId, 'emojis.manage') || window.hasPermission(serverId, 'server.manage'),
        // Backend sticker routes enforce server.manage ONLY (no
        // emojis.manage / stickers.manage grant exists server-side),
        // so the tab gate must match or users hit 403 on upload.
        'stickers': isOwner || window.hasPermission(serverId, 'server.manage'),
        'invites': isOwner || window.hasPermission(serverId, 'invites.manage'),
        // Backend webhook routes check the `webhooks.manage` grant only
        // (now defined in the backend catalog, so it is grantable).
        'webhooks': isOwner || window.hasPermission(serverId, 'webhooks.manage'),
        'automod': isOwner || window.hasPermission(serverId, 'server.automod') || window.hasPermission(serverId, 'server.manage'),
        // Ban listing server-side requires `members.ban` OR `bans.view`;
        // kick-only users get 403 on GET /bans, so drop members.kick here.
        'moderation': isOwner || window.hasPermission(serverId, 'members.ban') || window.hasPermission(serverId, 'bans.view'),
        'audit-log': isOwner || window.hasPermission(serverId, 'server.view_audit_log'),
        'onboarding': isOwner || window.hasPermission(serverId, 'server.manage') || window.hasPermission(serverId, 'onboarding.manage'),
        'delete': isOwner
    };
    
    modal.querySelectorAll('.settings-tab').forEach(tab => {
        const type = tab.dataset.tab;
        if (tabs[type] === false) {
            tab.classList.add('hidden');
        } else {
            tab.classList.remove('hidden');
        }
    });
    
    // Load current icon preview
    const preview = document.getElementById('server-icon-preview');
    if (preview) {
        preview.textContent = '';
        preview.style.backgroundImage = 'none';
        if (server.icon_url) {
            loadServerIconByServerId(preview, server.id);
        } else {
            preview.textContent = server.name.charAt(0).toUpperCase();
        }
    }
    
    // Reset to overview tab, including its roving Tab stop.
    // A reopened modal starts from the server's values again; the Channels
    // draft baseline from the previous session must not leak into this one.
    delete modal.dataset.channelsLoadedFor;
    const overviewTab = modal.querySelector('[data-tab="overview"]');
    selectServerSettingsTab({
        tabs: [...modal.querySelectorAll('.settings-tab')],
        panels: [...modal.querySelectorAll('.settings-panel')],
        selected: overviewTab,
    });
    
    // AutoMod event handlers — wire ONCE per modal lifetime. This function
    // runs on every openServerSettings() call, and re-attaching here stacked
    // duplicate listeners (N-th open fired every automod handler N times).
    if (!modal.dataset.automodWired) {
        modal.dataset.automodWired = '1';

        modal.querySelector('#create-automod-rule-btn')?.addEventListener('click', () => {
            resetAutomodEditor();
            document.getElementById('automod-editor-section').classList.remove('hidden');
            // A CSS @media rule cannot override a JS scroll behavior option.
            // Use an instant jump for reduced-motion users; everyone else
            // keeps the smooth scroll.
            const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
            document.getElementById('automod-editor-section').scrollIntoView({ behavior });
        });

        modal.querySelector('#automod-rule-type')?.addEventListener('change', (e) => {
            updateAutomodConfigVisibility(e.target.value);
        });

        modal.querySelector('#cancel-automod-rule-btn')?.addEventListener('click', () => {
            resetAutomodEditor();
        });

        modal.querySelector('#save-automod-rule-btn')?.addEventListener('click', () => {
            saveAutomodRule(modal.dataset.serverId);
        });

        modal.querySelector('#automod-action-timeout-check')?.addEventListener('change', (e) => {
            document.getElementById('automod-timeout-config')?.classList.toggle('hidden', !e.target.checked);
        });

        modal.querySelector('#open-regex-builder-btn')?.addEventListener('click', () => {
            openRegexBuilder();
        });
    }

    openModal('server-settings-modal');
}

// ==================== Role Management ====================

export {
  openServerSettings,
  validateMaxReactions,
};
