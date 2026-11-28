/**
 * Settings Security - 2FA authentication-failure announcements.
 *
 * handleDisable2FA() and handleConfirm2FA() write their async failure copy into
 * #disable-2fa-error / #2fa-error purely by setting textContent. Those elements
 * carry no aria-live and no role=alert/status, and the error branches make no
 * toast call, so assistive tech is never told that a 2FA action failed. This
 * module mirrors the same localizable copy into ONE persistent, visually
 * hidden live region. Every message it carries is a genuine auth failure --
 * invalid password, invalid/expired code, network error or server rejection --
 * so the region is role=alert / aria-live=assertive, matching the sibling
 * field-error announcers that flagTwoFAFieldError() escalates. A polite region
 * queued those urgent failures behind other status chatter. Routine
 * confirmations stay polite via the success toasts in twofa.js.
 *
 * Keeping the region empty after an account switch prevents a previous
 * account's 2FA outcome from being read out after a switch.
 *
 * @module settings/security/twofa-live-status
 */

export const TWOFA_LIVE_REGION_ID = 'twofa-live-region';

let _owner;

function currentDocument() {
    return typeof document === 'undefined' ? null : document;
}

/** Identity scope for the announcement: signed-in user else stored marker. */
function twofaOwner() {
    try {
        const state = globalThis.window?.AppState || globalThis.AppState;
        const id = state?.currentUser?.id
            ?? globalThis.localStorage?.getItem?.('plexichat-active-user-id');
        return id === null || id === undefined || id === '' ? 'anonymous' : String(id);
    } catch {
        return 'anonymous';
    }
}

/** Find or create the single, persistent visually-hidden 2FA region. */
export function ensureTwoFALiveRegion(documentRef = currentDocument()) {
    if (!documentRef || typeof documentRef.getElementById !== 'function') return null;
    let region = documentRef.getElementById(TWOFA_LIVE_REGION_ID);
    if (region) return region;
    const anchor = documentRef.getElementById('2fa-error')
        || documentRef.getElementById('disable-2fa-error')
        || documentRef.getElementById('2fa-status');
    if (!anchor || !anchor.parentNode) return null;
    region = documentRef.createElement('div');
    region.id = TWOFA_LIVE_REGION_ID;
    // Existing sr-only utility: visually hidden, no layout/style changes.
    region.className = 'pcx-sr-only';
    // Auth failures interrupt: sibling inline errors are escalated to
    // role=alert / aria-live=assertive by flagTwoFAFieldError(), so this
    // dedicated failure region must not stay polite behind routine chatter.
    region.setAttribute('role', 'alert');
    region.setAttribute('aria-live', 'assertive');
    region.setAttribute('aria-atomic', 'true');
    region.textContent = '';
    anchor.parentNode.insertBefore(region, anchor);
    return region;
}

/** Mirror 2FA failure copy into the assertive region; comparing text avoids re-announcing. */
export function announceTwoFAStatus(text, documentRef = currentDocument()) {
    const region = ensureTwoFALiveRegion(documentRef);
    if (!region) return false;
    const message = typeof text === 'string' ? text : '';
    if (region.textContent !== message) region.textContent = message;
    return true;
}

/** Empty the region so a stale outcome is never read after an account switch. */
export function clearTwoFAStatus(documentRef = currentDocument()) {
    const region = ensureTwoFALiveRegion(documentRef);
    if (!region || region.textContent === '') return false;
    region.textContent = '';
    return true;
}

/**
 * Fail-closed account-switch seam, matching the settings owner seams. Observe
 * the owner at the point of use; only an actual identity change clears the
 * region. Registered on window for a shared reconciliation hook; the 2FA
 * handlers also call it directly when that hook is unavailable.
 */
export function syncTwoFALiveOwner(owner = twofaOwner(), documentRef = currentDocument()) {
    if (owner === _owner) return owner;
    const hadOwner = _owner !== undefined;
    _owner = owner;
    if (hadOwner) clearTwoFAStatus(documentRef);
    return owner;
}

if (typeof window !== 'undefined' && window.addEventListener) {
    window.syncTwoFALiveOwner = syncTwoFALiveOwner;
}
