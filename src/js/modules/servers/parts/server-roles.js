/**
 * Role management UI plus realtime server create/update/delete handlers.
 *
 * Extracted from the original src/js/servers.js monolith; loaded via that
 * entry point so the historical "import './servers'" path stays stable.
 */

// Single source of truth: the catalog mirrors the backend SERVER_PERMISSIONS
// (previously this file carried its own divergent copy).
import { AVAILABLE_PERMISSIONS } from '../permissions.js';
import { showElementLoading } from '../../../ui/dom-loading.js';
import { openModal, closeModal } from '../../../ui/modal.js';
import { showConfirm } from '../../../ui/confirm.js';
import { createRoleDraftGuard } from './role-draft.js';
// Role names/ids are server-controlled. The window.* escapers are plain writable
// globals installed by ui/index.js; a page script, DOM-clobbering gadget or
// load-order race can replace them with identity functions and turn every
// innerHTML template below into stored XSS. Use the static implementations.
import { escapeHtml, escapeAttribute } from '../../../ui/sanitize.js';

const PERMISSION_LABELS = {
    'administrator': 'Administrator (Full Access)',
    'server.manage': 'Manage Server',
    'server.view_audit_log': 'View Audit Log',
    'server.automod': 'Manage AutoMod',
    'channels.view': 'View Channels',
    'channels.manage': 'Manage Channels',
    'roles.manage': 'Manage Roles',
    'members.kick': 'Kick Members',
    'members.ban': 'Ban Members',
    'messages.read': 'Read Messages',
    'members.manage_roles': 'Manage Member Roles',
    'members.manage_nicknames': 'Manage Nicknames',
    'invites.create': 'Create Invites',
    'invites.manage': 'Manage Invites',
    'messages.send': 'Send Messages',
    'messages.attach_files': 'Attach Files',
    'messages.embed_links': 'Embed Links',
    'messages.manage': 'Manage Messages',
    'messages.mention_everyone': 'Mention Everyone',
    'messages.add_reactions': 'Add Reactions',
    'messages.use_external_emojis': 'Use External Emojis',
    'messages.bypass_slowmode': 'Bypass Slowmode',
    'voice.connect': 'Connect to Voice',
    'voice.speak': 'Speak in Voice',
    'voice.mute_members': 'Mute Members',
    'voice.deafen_members': 'Deafen Members',
    'voice.move_members': 'Move Members',
    'events.view': 'View Events',
    'events.manage': 'Manage Events',
    'emojis.manage': 'Manage Emojis',
    'templates.manage': 'Manage Templates',
    'onboarding.manage': 'Manage Onboarding'
};

/**
 * Mirror the colour picker's #RRGGBB value into its visible hex output.
 * A native <input type="color"> shows only a swatch: without the hex text
 * the chosen colour is conveyed by hue alone, which colour-blind users
 * cannot read back and nobody can copy exactly. Guarded so stub documents
 * without the output node are unaffected.
 */
function syncRoleColorHex() {
    const output = document.getElementById('role-color-hex');
    const input = document.getElementById('role-color');
    if (output && input) output.textContent = input.value || '#99aab5';
}

/**
 * Identity of the account signed in to this tab. Captured before an awaited
 * role write and compared when it settles: a same-tab account switch reuses
 * this module and the shared role dialog, so a continuation from the previous
 * account must not toast, close the dialog or reload roles into the new one.
 * Returns '' when no identity is known, so anonymous callers still settle.
 * @returns {string}
 */
function accountScope() {
    return String(globalThis.AppState?.currentUser?.id ?? '');
}

// Inline error state for the Create/Edit Role name field. A failed submit
// flagged #role-name but left focus on whatever control was active and kept
// the invalid flag + message until the dialog was reopened; the correction
// listener drops them on the first edit (WCAG 3.3.1 / 1.3.1).
const ROLE_NAME_ERROR_HANDLER = Symbol('pcxRoleNameErrorHandler');

function clearRoleNameError(input, error) {
    if (error) error.textContent = '';
    if (!input) return;
    input.removeAttribute('aria-invalid');
    const handler = input[ROLE_NAME_ERROR_HANDLER];
    if (handler) {
        input.removeEventListener('input', handler);
        delete input[ROLE_NAME_ERROR_HANDLER];
    }
}

function openCreateRoleModal(serverId) {
    let modal = document.getElementById('role-modal');
    if (!modal) {
        modal = createRoleModal();
    }
    
    modal.dataset.serverId = serverId;
    modal.dataset.roleId = '';
    modal._roleDraftGuard?.clear();
    modal.querySelector('.modal-header h2').textContent = 'Create Role';
    
    // Reset form
    const nameInput = document.getElementById('role-name');
    const nameHint = document.getElementById('role-name-hint');
    nameInput.value = 'New Role';
    nameInput.disabled = false;
    if (nameHint) nameHint.textContent = '';
    document.getElementById('role-color').value = '#99aab5';
    syncRoleColorHex();
    document.getElementById('role-hoist').checked = false;
    document.getElementById('role-mentionable').checked = false;
    const permFilter = document.getElementById('role-perm-filter');
    if (permFilter) permFilter.value = '';
    modal.querySelectorAll('.perm-item').forEach(item => item.classList.remove('hidden'));
    
    // Clear permissions
    modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = false);
    
    clearRoleNameError(nameInput, document.getElementById('role-error'));
    openModal('role-modal');
}

function openEditRoleModal(serverId, role) {
    let modal = document.getElementById('role-modal');
    if (!modal) {
        modal = createRoleModal();
    }
    
    modal.dataset.serverId = serverId;
    modal.dataset.roleId = role.id;
    modal._roleDraftGuard?.clear();
    modal.querySelector('.modal-header h2').textContent = 'Edit Role';
    
    // Populate form
    const nameInput = document.getElementById('role-name');
    const nameHint = document.getElementById('role-name-hint');
    nameInput.value = role.name;
    nameInput.disabled = !!role.is_default;
    if (nameHint) {
        nameHint.textContent = role.is_default ? 'Default role name cannot be changed' : '';
    }
    document.getElementById('role-color').value = role.color || '#99aab5';
    syncRoleColorHex();
    document.getElementById('role-hoist').checked = role.hoist || false;
    document.getElementById('role-mentionable').checked = role.mentionable || false;
    const permFilter = document.getElementById('role-perm-filter');
    if (permFilter) permFilter.value = '';
    modal.querySelectorAll('.perm-item').forEach(item => item.classList.remove('hidden'));
    
    // Populate permissions
    const perms = role.permissions || {};
    modal.querySelectorAll('.perm-checkbox').forEach(cb => {
        cb.checked = !!perms[cb.dataset.perm];
    });
    
    clearRoleNameError(nameInput, document.getElementById('role-error'));
    openModal('role-modal');
}

/**
 * Accessible name for the icon-only dismiss button of the Create/Edit Role
 * settings modal. The `&times;` glyph carries no reliable accessible name, so
 * without a label assistive tech announces a bare "button". This helper is
 * pure -- derived only from a constant, with no module-level mutable state --
 * so the label cannot leak across account switches. The caller escapes it with
 * `escapeAttribute`.
 * @returns {string}
 */
function roleModalCloseLabel() {
    return 'Close role dialog';
}

function createRoleModal() {
    const modal = document.createElement('div');
    modal.id = 'role-modal';
    modal.className = 'modal hidden';
    
    let permsHtml = '';
    for (const [key, description] of Object.entries(AVAILABLE_PERMISSIONS)) {
        const label = PERMISSION_LABELS[key] || description;
        permsHtml += `
            <div class="perm-item" data-label="${escapeHtml(label.toLowerCase())}" data-perm="${escapeHtml(key)}">
                <label class="checkbox-label">
                    <input type="checkbox" class="perm-checkbox" data-perm="${escapeHtml(key)}">
                    <span>${escapeHtml(label)}</span>
                </label>
            </div>
        `;
    }

    modal.innerHTML = `
        <div class="modal-overlay"></div>
        <div class="modal-content">
            <div class="modal-header modal-header-has-close">
                <h2>Create Role</h2>
                <button class="close-btn" data-close aria-label="${escapeAttribute(roleModalCloseLabel())}" title="${escapeAttribute(roleModalCloseLabel())}">&times;</button>
            </div>
            <form id="role-form">
                <div class="form-group">
                    <label for="role-name">Role Name</label>
                    <input type="text" id="role-name" required minlength="1" maxlength="100" value="New Role" aria-describedby="role-error role-name-hint">
                    <div class="input-hint" id="role-name-hint"></div>
                </div>
                <div class="form-group">
                    <label for="role-color">Color</label>
                    <input type="color" id="role-color" value="#99aab5" aria-describedby="role-color-hex">
                    <output id="role-color-hex" class="role-color-hex" for="role-color">#99aab5</output>
                </div>
                <div class="form-group checkbox-group">
                    <label>
                        <input type="checkbox" id="role-hoist">
                        Display separately in member list
                    </label>
                </div>
                <div class="form-group checkbox-group">
                    <label>
                        <input type="checkbox" id="role-mentionable">
                        Allow anyone to mention this role
                    </label>
                </div>
                
                <div class="permissions-section">
                    <h3 id="role-permissions-group-label">Permissions</h3>
                    <div class="permissions-toolbar">
                        <input type="text" id="role-perm-filter" aria-label="Filter permissions" placeholder="Filter permissions">
                        <div class="perm-actions">
                            <button type="button" class="btn btn-secondary btn-small" id="role-perm-select-all">Select all</button>
                            <button type="button" class="btn btn-secondary btn-small" id="role-perm-clear">Clear</button>
                        </div>
                    </div>
                    <div class="permissions-list" role="group" aria-labelledby="role-permissions-group-label">
                        ${permsHtml}
                    </div>
                </div>

                <div class="error-message" id="role-error" role="alert" aria-live="assertive"></div>
                <div class="modal-actions">
                    <button type="button" class="btn btn-secondary" data-close>Cancel</button>
                    <button type="submit" class="btn btn-primary">Save</button>
                </div>
            </form>
        </div>
    `;
    document.body.appendChild(modal);

    const form = modal.querySelector('#role-form');
    // The role dialog accepts typed input (name, colour, permission
    // toggles). One veto on the modal covers Escape, the overlay, X and
    // Cancel, because every dismissal path funnels through closeModal().
    const roleDraft = createRoleDraftGuard();
    modal._roleDraftGuard = roleDraft;
    form.addEventListener('input', roleDraft.markDirty);
    form.addEventListener('change', roleDraft.markDirty);
    modal._mayClose = () => roleDraft.mayClose((message) => window.confirm?.(message));
    // Keep the visible hex cue in step while the swatch is dragged, so the
    // value behind the hue is always readable (and announceable).
    modal.querySelector('#role-color')?.addEventListener('input', syncRoleColorHex);

    modal.querySelector('.modal-overlay').addEventListener('click', () => closeModal('role-modal'));
    modal.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', () => closeModal('role-modal'));
    });
    
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const serverId = modal.dataset.serverId;
        const roleId = modal.dataset.roleId;
        const error = document.getElementById('role-error');
        const nameInput = document.getElementById('role-name');
        function showRoleError(message) {
            clearRoleNameError(nameInput, error);
            error.textContent = message || '';
            if (!message) return;
            nameInput.setAttribute('aria-invalid', 'true');
            // The first correction drops the invalid flag and the message, so
            // a fixed name stops reading as invalid immediately.
            const onCorrection = () => clearRoleNameError(nameInput, error);
            nameInput[ROLE_NAME_ERROR_HANDLER] = onCorrection;
            nameInput.addEventListener('input', onCorrection);
        }
        
        const perms = {};
        modal.querySelectorAll('.perm-checkbox').forEach(cb => {
            if (cb.checked) perms[cb.dataset.perm] = true;
        });

        const data = {
            color: document.getElementById('role-color').value,
            hoist: document.getElementById('role-hoist').checked,
            mentionable: document.getElementById('role-mentionable').checked,
            permissions: perms
        };

        // The default (@everyone) role's name field is disabled because the
        // name is locked. A disabled field must be left out of the payload:
        // the server treats any present `name` key on that role as a rename
        // attempt and rejects the whole update, so echoing the unchanged
        // value would make colour and permission edits fail too.
        if (!nameInput.disabled) {
            data.name = nameInput.value.trim();
            if (!data.name) {
                showRoleError('Role name is required');
                // Send the user to the field they must fix; a disabled name
                // (the default @everyone role) cannot take focus.
                if (!nameInput.disabled && typeof nameInput.focus === 'function') nameInput.focus();
                return;
            }
        }

        // A second activation must not fire another create/update while this
        // one is in flight: the two writes can interleave on the server and
        // the slower response overwrite the newer role. Enter in a field
        // dispatches submit even while the button is disabled, so a disabled
        // control alone is not a fence. Guard on a modal-scoped flag (the
        // listener is bound once at modal creation) and expose the busy state
        // through disabled + aria-busy, as sibling async settings actions do.
        if (modal._roleSaveInFlight) return;
        modal._roleSaveInFlight = true;
        const submitBtn = form.querySelector('button[type="submit"]');
        const originalLabel = submitBtn ? submitBtn.textContent : null;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.setAttribute('aria-busy', 'true');
            submitBtn.textContent = 'Saving...';
        }
        const releaseSave = () => {
            modal._roleSaveInFlight = false;
            if (!submitBtn) return;
            submitBtn.disabled = false;
            submitBtn.removeAttribute('aria-busy');
            submitBtn.textContent = originalLabel;
        };

        // Pin the dialog's owner before the request. A same-tab account switch
        // reuses this module and the shared modal while the save is in flight;
        // the continuation below (error copy, toast, draft clear, close and
        // roles reload) belongs to the previous account's dialog, not the new
        // account's.
        const ownerAccountId = accountScope();

        let result;
        try {
            if (roleId) {
                result = await PlexiAPI.updateRole(serverId, roleId, data);
            } else {
                result = await PlexiAPI.createRole(serverId, data);
            }
        } catch (err) {
            // A network failure rejects the request. Without this branch the
            // rejection escapes the submit handler and #role-error (the
            // assertive alert region) stays empty, so screen-reader users get
            // no feedback that the save failed. Route it through the same
            // announced node used for a resolved {error} response.
            // A failure from the previous account's request is not the new
            // account's error: do not announce it in its dialog.
            if (ownerAccountId !== accountScope()) return;
            showRoleError((err && err.message) || 'Failed to save role');
            return;
        } finally {
            // Every outcome -- resolved success, resolved {error}, or a
            // rejected request -- hands the button back so a failed save is
            // retryable and never stays stuck disabled/busy.
            releaseSave();
        }

        // The account changed while the save was in flight: drop the whole
        // continuation so the previous account's result cannot close the new
        // account's dialog, clear its draft, toast in its name or start a
        // roles load for a server it is not looking at.
        if (ownerAccountId !== accountScope()) return;

        if (result.error) {
            showRoleError(result.error.message || 'Failed to save role');
            return;
        }

        window.showToast(roleId ? 'Role updated' : 'Role created', 'success');
        // Persisted values are no longer an unsaved draft: clear before the
        // guarded close so a successful save never raises the discard warning.
        roleDraft.clear();
        closeModal('role-modal');
        loadServerRoles(serverId);
    });

    const permFilter = modal.querySelector('#role-perm-filter');
    if (permFilter) {
        permFilter.addEventListener('input', () => {
            const term = permFilter.value.trim().toLowerCase();
            modal.querySelectorAll('.perm-item').forEach(item => {
                const label = item.dataset.label || '';
                const permKey = item.dataset.perm || '';
                const match = !term || label.includes(term) || permKey.includes(term);
                item.classList.toggle('hidden', !match);
            });
        });
    }

    const selectAllBtn = modal.querySelector('#role-perm-select-all');
    if (selectAllBtn) {
        selectAllBtn.addEventListener('click', () => {
            modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = true);
        });
    }

    const clearBtn = modal.querySelector('#role-perm-clear');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            modal.querySelectorAll('.perm-checkbox').forEach(cb => cb.checked = false);
        });
    }
    
    return modal;
}

async function deleteRole(serverId, roleId, roleName) {
    // Pin the owner before the confirm dialog: it can stay open while the
    // user switches accounts, and the delete request would then run under the
    // new account's credentials against the previous account's server.
    const ownerAccountId = accountScope();
    const confirmed = await showConfirm({
        title: 'Delete role',
        message: `Are you sure you want to delete the role "${roleName}"? This cannot be undone.`,
        confirmLabel: 'Delete role',
        cancelLabel: 'Cancel',
        destructive: true,
        focusConfirm: true,
    });
    if (!confirmed) return;
    if (ownerAccountId !== accountScope()) return;
    
    const result = await PlexiAPI.deleteRole(serverId, roleId);
    // A same-tab switch during the request makes the toast and the roles
    // reload a continuation of the previous account: drop it.
    if (ownerAccountId !== accountScope()) return;
    if (result.error) {
        window.showToast('Failed to delete role: ' + result.error.message, 'error');
        return;
    }
    
    window.showToast('Role deleted', 'success');
    loadServerRoles(serverId);
}

function handleServerCreate(data) {
    const serverId = String(data.id || data.server_id);
    if (!AppState.servers.find(s => String(s.id) === serverId)) {
        // Ensure data object has id field if it came as server_id
        if (!data.id && data.server_id) data.id = data.server_id;
        AppState.servers.push(data);
        window.renderServerList();
    }
}

function handleServerUpdate(data) {
    const serverId = String(data.id || data.server_id);
    const index = AppState.servers.findIndex(s => String(s.id) === serverId);
    if (index !== -1) {
        AppState.servers[index] = { ...AppState.servers[index], ...data };
        window.renderServerList();
        
        if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
            AppState.currentServer = AppState.servers[index];
            const headerTitle = document.getElementById('channel-header')?.querySelector('h2');
            if (headerTitle) headerTitle.textContent = data.name || AppState.currentServer.name;
        }
    }
}

function handleServerDelete(data) {
    const serverId = String(data.id || data.server_id);
    // GUILD_DELETE is delivered when the server is deleted OR when this
    // account is removed from it. Either way our membership - and with it the
    // Stash authorization for that server's items - is gone. Cached signed
    // URLs are keyed only by item id, so fail closed and drop them all.
    try { globalThis.window?.invalidateStashCapability?.(); } catch { /* no Stash UI */ }
    try { globalThis.window?.revokeAvatarCaches?.(); } catch { /* no avatar UI */ }
    AppState.servers = AppState.servers.filter(s => String(s.id) !== serverId);
    window.renderServerList();
    
    if (AppState.currentServer && String(AppState.currentServer.id) === serverId) {
        AppState.currentServer = null;
        AppState.currentChannel = null;
        // Pre-nulling currentServer defeats _selectServer's server-switch
        // dismissal (previous and next both read null), and the Home
        // landing may never call selectChannel, so dismiss the body-level
        // popups and thread panels bound to the deleted server's channel
        // here, each isolated so a throwing hide cannot abort the
        // navigation. Mirrors handleChannelDelete / deleteChannel.
        try { window.MentionAutocomplete?.hide(); } catch { /* mention popup unavailable */ }
        try { window.SlashCommands?.hide(); } catch { /* slash popup unavailable */ }
        try { window.EmojiPicker?.hide(); } catch { /* emoji picker unavailable */ }
        try { window.StickerPicker?.hide(); } catch { /* sticker picker unavailable */ }
        try { window.ContextMenu?.hide(); } catch { /* context menu unavailable */ }
        try { window.closeThreadPanels?.(); } catch { /* thread panels unavailable */ }
        window.selectServer('home');
    }
}

/**
 * Monotonic claim counter for the shared roles-settings list. Module-scoped so
 * it survives reopening the settings modal and same-tab server / account
 * switches. A local request number plus the captured server / account ids —
 * never cached user data — so nothing leaks across accounts and no new UI
 * string is added.
 */
let rolesSettingsLoadGeneration = 0;

async function loadServerRoles(serverId) {
    const list = document.getElementById('roles-list');
    if (!list) return;

    const accountId = String(globalThis.AppState?.currentUser?.id ?? '');
    const contextServerId = String(serverId ?? '');
    const generation = (rolesSettingsLoadGeneration += 1);
    // A late response for a server/account the user has already left must not
    // paint into the reused settings list (or AppState.roles). Require this to
    // be the newest request and the still-active server and account before
    // touching shared state or the DOM.
    const isCurrent = () =>
        generation === rolesSettingsLoadGeneration
        && contextServerId === String(globalThis.AppState?.currentServer?.id ?? '')
        && accountId === String(globalThis.AppState?.currentUser?.id ?? '');

    showElementLoading(list, 'Loading roles...');
    // The overlay is purely visual; mark the list itself busy so assistive tech
    // knows the roles request is in flight. The flag is released for both the
    // success and failure settles below, and for a thrown request.
    list.setAttribute('aria-busy', 'true');

    try {
        const result = await PlexiAPI.getRoles(serverId);
        if (!isCurrent()) return;
        if (result.error) {
            list.innerHTML = '<div class="error" role="alert">Failed to load roles <button type="button" class="btn btn-secondary roles-list-retry" aria-label="Retry loading roles">Retry</button></div>';
            list.querySelector('.roles-list-retry')?.addEventListener('click', () => { void loadServerRoles(serverId); });
            return;
        }

        const roles = Array.isArray(result) ? result : (result.roles || []);
        AppState.roles = AppState.roles || {};
        AppState.roles[serverId] = roles;
        renderRolesList(serverId, roles);
    } finally {
        // A superseded load no longer owns the shared list: leave the busy
        // flag to the newest request so a stale response cannot clear it.
        if (isCurrent()) list.setAttribute('aria-busy', 'false');
    }
}

// Role colours arrive from the API and are interpolated into a `style`
// attribute. Only a strict #RRGGBB value may pass: a value such as
// `red;background-image:url(...)` would otherwise inject extra CSS
// declarations. This mirrors the allowlist in the AutoMod role selector.
function safeRoleColor(color) {
    return typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '';
}

function renderRolesList(serverId, roles) {
    const list = document.getElementById('roles-list');
    if (!list) return;

    if (roles.length === 0) {
        list.innerHTML = '<div class="empty">No roles yet. Create one to get started.</div>';
        return;
    }

    list.innerHTML = roles.map(role => {
        const roleColor = safeRoleColor(role.color);
        const color = roleColor ? `style="color:${roleColor}"` : '';
        const permCount = Object.keys(role.permissions || {}).filter(k => role.permissions[k]).length;
        // A bare, non-focusable row gave keyboard users no tab stop and screen
        // readers no combined name. Label the focusable row with the role name
        // and the count shown inside it; escapeAttribute keeps server-controlled
        // role names from breaking out of the aria-label attribute.
        // Colour must not be the only cue: name the hex in the row's
        // accessible name and print it as visible text, so the role stays
        // distinguishable when hue is lost (colour blindness / greyscale).
        // The dot itself is then decorative and hidden from assistive tech.
        const roleLabel = roleColor
            ? `${role.name}, ${permCount} permissions, color ${roleColor}`
            : `${role.name}, ${permCount} permissions`;
        const colorHex = roleColor
            ? `<span class="role-color-hex">${escapeHtml(roleColor)}</span>`
            : '';
        return `
            <div class="role-item" role="group" tabindex="0" aria-label="${escapeAttribute(roleLabel)}" data-role-id="${escapeAttribute(String(role.id))}">
                <div class="role-info">
                    <span class="role-dot" aria-hidden="true" ${color}></span>
                    <span class="role-name" ${color}>${escapeHtml(role.name)}</span>
                    ${colorHex}
                    <span class="role-count">${permCount} permissions</span>
                </div>
                <div class="role-actions">
                    <button class="icon-btn edit-role-btn" title="Edit role" aria-label="Edit role" data-role-id="${escapeAttribute(String(role.id))}">
                        <i class="ph ph-pencil-simple"></i>
                    </button>
                    <button class="icon-btn delete-role-btn danger" title="Delete role" aria-label="Delete role" data-role-id="${escapeAttribute(String(role.id))}" data-role-name="${escapeAttribute(role.name)}">
                        <i class="ph ph-trash"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    list.querySelectorAll('.edit-role-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const role = (AppState.roles[serverId] || []).find(r => String(r.id) === btn.dataset.roleId);
            if (role) openEditRoleModal(serverId, role);
        });
    });

    list.querySelectorAll('.delete-role-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteRole(serverId, btn.dataset.roleId, btn.dataset.roleName);
        });
    });
}

// ==================== Server Settings Helpers ====================

// Expose to the classic-script callers (live-update.js resolves this through
// the bare global after an inbound gateway event).
window.loadServerRoles = loadServerRoles;

export {
  loadServerRoles,
  renderRolesList,
  AVAILABLE_PERMISSIONS,
  openCreateRoleModal,
  openEditRoleModal,
  createRoleModal,
  deleteRole,
  handleServerCreate,
  handleServerUpdate,
  handleServerDelete,
};
