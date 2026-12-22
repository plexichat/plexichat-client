/**
 * Settings Module - Passkeys (WebAuthn)
 * @module settings/security/passkeys
 */

import { currentPasskeys, setCurrentPasskeys } from '../state.js';
import { settingsEscapeHtml, settingsEscapeAttribute, base64urlToBuffer, bufferToBase64url } from '../utils.js';
import { PlexiAPI } from '../../api.js';
import { flagFieldError, clearFieldError } from '../../app/form-field-errors.js';
import { getDateTimeFormatter } from '../../ui/format.js';
import { openModal, closeModal } from '../../ui/modal.js';

// Passkey rows format created_at with a bare Date#toLocaleDateString(), which
// allocates a fresh Intl.DateTimeFormat per row, per render. The label is a pure
// function of the instant plus the runtime locale, so reuse the shared bounded
// formatter cache. Only the immutable formatter is shared: each row's own
// timestamp is still passed to .format(), so no row can show another's date.
const PASSKEY_DATE_FORMAT_KIND = 'settings-passkey-created-date';
// ECMA-402 ToDateTimeOptions("date"): a bare toLocaleDateString() fills in
// these three fields as "numeric", keeping output byte-identical in every locale.
const PASSKEY_DATE_FORMAT_OPTIONS = Object.freeze({
    year: 'numeric', month: 'numeric', day: 'numeric',
});

// Remember the control that opened the Add Passkey dialog so dismissal can
// return keyboard focus to it instead of dropping focus back to <body>.
let addPasskeyOpener = null;

/**
 * Formats a passkey's creation timestamp for display.
 *
 * The API serves ``created_at`` in Unix milliseconds (the passkey manager
 * stamps it with the millisecond helper). A value below the millisecond
 * epoch boundary is read as seconds so a legacy response still renders
 * correctly instead of landing in the year ~55,000.
 *
 * @param {number|string|null} createdAt - Passkey creation timestamp
 * @returns {string} Localized date, or 'Unknown' when absent or invalid
 * @function
 * @export
 * @name formatPasskeyCreatedAt
 */
export function formatPasskeyCreatedAt(createdAt) {
    const value = Number(createdAt);
    if (!Number.isFinite(value) || value <= 0) return 'Unknown';
    const ms = value < 10000000000 ? value * 1000 : value;
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    return getDateTimeFormatter(PASSKEY_DATE_FORMAT_KIND, PASSKEY_DATE_FORMAT_OPTIONS).format(date);
}

/**
 * Paints the terminal load failure with a Retry control.
 *
 * The failure used to be a dead end: the error copy had no recovery action, so
 * a transient request failure could only be retried by leaving Settings and
 * coming back. The control re-runs the same load in place and disables itself
 * while that request is in flight, so repeated clicks cannot stack requests.
 * A repeated failure rebuilds this state and detaches the clicked control, so
 * focus moves to the fresh Retry instead of dropping the keyboard user on
 * <body>; a success renders rows (or the honest empty state) and leaves no
 * Retry behind.
 *
 * @param {HTMLElement} passkeyList - The #passkey-list container
 */
function renderPasskeyLoadError(passkeyList) {
    passkeyList.innerHTML = '<p class="text-danger">Failed to load passkeys.</p><button type="button" class="btn btn-secondary passkey-list-retry" aria-label="Retry loading passkeys">Retry</button>';
    passkeyList.querySelector('.passkey-list-retry')?.addEventListener('click', async (event) => {
        const retry = event.currentTarget;
        if (retry.disabled) return;
        retry.disabled = true;
        retry.setAttribute('aria-busy', 'true');
        await loadPasskeys();
        const next = passkeyList.querySelector('.passkey-list-retry');
        if (next && typeof next.focus === 'function') next.focus();
    });
}

/**
 * Loads passkeys from the server
 * @async
 * @function
 * @export
 * @name loadPasskeys
 */
export async function loadPasskeys() {
    const passkeyList = document.getElementById('passkey-list');
    const addPasskeyBtn = document.getElementById('add-passkey-btn');
    const passkeyUnsupported = document.getElementById('passkey-unsupported');

    if (!window.PublicKeyCredential) {
        passkeyList.innerHTML = '<p class="text-muted">Passkeys are not supported in this browser.</p>';
        if (passkeyUnsupported) passkeyUnsupported.style.display = 'block';
        return;
    }

    try {
        const passkeys = await PlexiAPI.listPasskeys();
        // PlexiAPI resolves with {error} rather than throwing, and that object
        // is truthy: `passkeys || []` kept it, published it through
        // setCurrentPasskeys (the rename/revoke flows search that list) and
        // then threw from `.map`, so a refused load left the shared state a
        // non-array. Report the refusal and leave the state alone instead.
        if (!Array.isArray(passkeys)) {
            renderPasskeyLoadError(passkeyList);
            if (addPasskeyBtn) addPasskeyBtn.style.display = 'inline-flex';
            return;
        }

        setCurrentPasskeys(passkeys);

        if (passkeys.length === 0) {
            passkeyList.innerHTML = '<p class="text-muted">No passkeys registered yet.</p>';
        } else {
            // `device_type` and `id` are interpolated raw into innerHTML here,
            // while the neighbouring `device_name` is escaped. `device_type` is
            // a free-form Optional[str] on the server (no pattern constraint),
            // so a stored value carrying markup rendered as HTML; `id` was an
            // unescaped `data-id="..."` attribute sink. Both now go through the
            // canonical escapers.
            passkeyList.innerHTML = passkeys.map(pk => `
                <div class="passkey-item" data-id="${settingsEscapeAttribute(pk.id)}">
                    <div class="passkey-info">
                        <div class="passkey-icon">
                            <i class="ph ph-lock"></i>
                        </div>
                        <div class="passkey-details">
                            <span class="passkey-name">${settingsEscapeHtml(pk.device_name || 'Unknown Device')}</span>
                            <span class="passkey-meta">${settingsEscapeHtml(pk.device_type || 'Passkey')} • Added ${formatPasskeyCreatedAt(pk.created_at)}</span>
                        </div>
                    </div>
                    <div class="passkey-actions">
                        <button class="btn btn-small btn-icon rename-passkey-btn" title="Rename" aria-label="Rename passkey" data-id="${settingsEscapeAttribute(pk.id)}">
                            <i class="ph ph-pencil-simple"></i>
                        </button>
                        <button class="btn btn-small btn-icon btn-danger revoke-passkey-btn" title="Remove" aria-label="Remove passkey" data-id="${settingsEscapeAttribute(pk.id)}">
                            <i class="ph ph-trash"></i>
                        </button>
                    </div>
                </div>
            `).join('');

            document.querySelectorAll('.revoke-passkey-btn').forEach(btn => {
                btn.addEventListener('click', () => revokePasskey(btn.dataset.id, btn));
            });
            document.querySelectorAll('.rename-passkey-btn').forEach(btn => {
                btn.addEventListener('click', () => renamePasskey(btn.dataset.id));
            });
        }

        if (addPasskeyBtn) addPasskeyBtn.style.display = 'inline-flex';
    } catch (err) {
        console.error('Failed to load passkeys:', err);
        renderPasskeyLoadError(passkeyList);
    }
}

/**
 * Shows the add passkey modal
 * @function
 * @export
 * @name showAddPasskeyModal
 */
export function showAddPasskeyModal() {
    const modal = document.getElementById('add-passkey-modal');
    if (modal) {
        addPasskeyOpener = document.activeElement;
        // Route through the shared modal stack: openModal() supplies the
        // dialog role/name and initial focus and makes the page behind inert;
        // the stack's Escape handler and Tab trap (bound on the settings page)
        // then apply. A raw .hidden toggle left the dialog outside all of it.
        openModal('add-passkey-modal');
        document.getElementById('passkey-device-name').value = '';
        clearFieldError('passkey-device-name', 'add-passkey-error');
        document.getElementById('passkey-device-name').focus();
    }
}

/**
 * Hides the add passkey modal
 * @function
 * @export
 * @name hideAddPasskeyModal
 */
export function hideAddPasskeyModal() {
    const modal = document.getElementById('add-passkey-modal');
    // Leave through the shared stack as well, so the dialog is popped off it
    // (and the page un-inerted) instead of only being visually hidden.
    if (modal) closeModal('add-passkey-modal');

    // Return focus to whatever opened the dialog (the "Add Passkey"
    // button), falling back to the trigger when the opener is gone or no
    // longer focusable.
    const previous = addPasskeyOpener;
    addPasskeyOpener = null;
    const trigger = document.getElementById('add-passkey-btn');
    const target = previous && previous !== document.body
        && typeof previous.focus === 'function'
        && document.contains(previous)
        ? previous
        : trigger;
    if (target && typeof target.focus === 'function') target.focus();
}

/**
 * Handles the add passkey form submission
 * @async
 * @function
 * @export
 * @name handleAddPasskey
 */
export async function handleAddPasskey(e) {
    e.preventDefault();
    const deviceName = document.getElementById('passkey-device-name').value.trim();
    const errorDiv = document.getElementById('add-passkey-error');
    const submitBtn = e.target.querySelector('button[type="submit"]');

    if (!deviceName) {
        flagFieldError('passkey-device-name', 'add-passkey-error', 'Please enter a device name.');
        return;
    }

    clearFieldError('passkey-device-name', 'add-passkey-error');
    submitBtn.disabled = true;
    submitBtn.dataset.originalText = 'Continue';
    submitBtn.innerHTML = window.renderSpinner('sm') + ' Registering...';
    // The spinner is aria-hidden and the button is disabled while the WebAuthn
    // ceremony and registration POST are in flight. Mirror that purely visual
    // busy state into aria-busy on both the control and its dialog region, as
    // the sibling async submit handlers do, so assistive tech knows the
    // submission has not finished.
    submitBtn.setAttribute('aria-busy', 'true');
    document.getElementById('add-passkey-modal')?.setAttribute?.('aria-busy', 'true');

    try {
        const optionsResult = await PlexiAPI.getPasskeyRegisterOptions(deviceName);

        if (optionsResult.error) {
            throw new Error(optionsResult.error.message || 'Failed to get registration options');
        }

        const { challenge_id, options } = optionsResult;

        const regOptions = {
            ...options,
            challenge: base64urlToBuffer(options.challenge),
            user: {
                ...options.user,
                id: base64urlToBuffer(options.user.id)
            },
            excludeCredentials: options.excludeCredentials ? options.excludeCredentials.map(cred => ({
                ...cred,
                id: base64urlToBuffer(cred.id)
            })) : undefined
        };

        const credential = await navigator.credentials.create({ publicKey: regOptions });

        const credentialForServer = {
            id: credential.id,
            rawId: bufferToBase64url(credential.rawId),
            type: credential.type,
            response: {
                clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
                attestationObject: bufferToBase64url(credential.response.attestationObject)
            }
        };

        const regResult = await PlexiAPI.registerPasskey(challenge_id, credentialForServer);

        if (regResult.error) {
            throw new Error(regResult.error.message || 'Registration failed');
        }

        hideAddPasskeyModal();
        await loadPasskeys();
        window.showToast('Passkey added successfully!', 'success');

    } catch (err) {
        console.error('Passkey registration error:', err);
        if (err.name === 'NotAllowedError') {
            errorDiv.textContent = 'Registration was cancelled or timed out.';
        } else if (err.name === 'SecurityError') {
            errorDiv.textContent = 'Security error. Ensure you are using HTTPS or localhost.';
        } else {
            errorDiv.textContent = err.message || 'Failed to add passkey';
        }
        // Mirror the rejected async registration into the shared field-error
        // contract: flag the offending control, link + announce the visible
        // message, move focus there, and clear everything on first correction,
        // exactly like the client-side empty-name path above.
        flagFieldError('passkey-device-name', 'add-passkey-error', errorDiv.textContent);
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Continue';
        submitBtn.removeAttribute('aria-busy');
        document.getElementById('add-passkey-modal')?.removeAttribute?.('aria-busy');
    }
}

/**
 * Revokes a passkey
 * @async
 * @function
 * @export
 * @name revokePasskey
 */
// A successful revoke rebuilds #passkey-list via loadPasskeys(), which
// detaches the clicked Remove button. Remember whether it held focus and the
// row slot it occupied, then move focus to the Remove button of the row that
// slides into that slot (scanning forward, then backward), or keep a focus
// stop on the list when no row remains -- mirroring refocusApplicationDelete
// for application cards. A revoke that never held focus must not steal it.
function refocusPasskeyRevoke(list, hadFocus, slot) {
    if (!hadFocus || !list) return;
    const rows = list.querySelectorAll('.passkey-item');
    const start = rows.length ? Math.min(Math.max(slot, 0), rows.length - 1) : 0;
    let nextBtn = null;
    for (let i = start; i < rows.length && !nextBtn; i += 1) {
        nextBtn = rows[i].querySelector('.revoke-passkey-btn');
    }
    for (let i = start - 1; i >= 0 && !nextBtn; i -= 1) {
        nextBtn = rows[i].querySelector('.revoke-passkey-btn');
    }
    if (nextBtn) {
        nextBtn.focus();
    } else {
        // No row left to host focus: keep a focus stop in the list so a keyboard
        // user is not dumped on <body>.
        if (!list.hasAttribute('tabindex')) list.setAttribute('tabindex', '-1');
        list.focus();
    }
}

export async function revokePasskey(passkeyId, sourceBtn = null) {
    if (!confirm('Are you sure you want to remove this passkey? You will no longer be able to sign in with it.')) {
        return;
    }

    const btn = sourceBtn || Array.from(document.querySelectorAll('.revoke-passkey-btn'))
        .find((b) => String(b.dataset.id) === String(passkeyId));
    const hadFocus = btn ? document.activeElement === btn : false;
    const row = btn?.closest('.passkey-item');
    const list = document.getElementById('passkey-list');
    const slot = row && list
        ? Array.prototype.indexOf.call(list.querySelectorAll('.passkey-item'), row)
        : -1;

    try {
        const result = await PlexiAPI.revokePasskey(passkeyId);
        if (result.error) {
            throw new Error(result.error.message);
        }
        await loadPasskeys();
        refocusPasskeyRevoke(document.getElementById('passkey-list') || list, hadFocus, slot);
        window.showToast('Passkey removed successfully', 'success');
    } catch (err) {
        console.error('Failed to revoke passkey:', err);
        window.showToast('Failed to remove passkey: ' + err.message, 'error');
    }
}

/**
 * Renames a passkey
 * @async
 * @function
 * @export
 * @name renamePasskey
 */
export async function renamePasskey(passkeyId) {
    // Normalize with String(): ids arrive as decimal strings from the API
    // and as dataset strings from the DOM, and loose equality would silently
    // coerce a 64-bit snowflake through Number and miss the match.
    const passkey = currentPasskeys.find(pk => String(pk.id) === String(passkeyId));
    if (!passkey) return;

    const newName = prompt('Enter a new name for this passkey:', passkey.device_name);
    if (!newName || newName.trim() === passkey.device_name) return;

    try {
        const result = await PlexiAPI.renamePasskey(passkeyId, newName.trim());
        if (result.error) {
            throw new Error(result.error.message);
        }
        await loadPasskeys();
        window.showToast('Passkey renamed successfully', 'success');
    } catch (err) {
        console.error('Failed to rename passkey:', err);
        window.showToast('Failed to rename passkey: ' + err.message, 'error');
    }
}

// Re-export state
export { currentPasskeys, setCurrentPasskeys } from '../state.js';