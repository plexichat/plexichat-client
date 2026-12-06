/**
 * Capability gating for the PlexiBoard "New board" action.
 *
 * The backend feature flag is `artifacts_whiteboard`. The home never offers a
 * create action that the server cannot serve; when the capability is missing it
 * renders a disabled action plus a short explanation instead of hiding the
 * feature silently.
 */

import { button, el, icon } from './dom.js';
// A capability overlay is decoded from JSON and can be tampered with. Read the
// flag by own property only, and normalize false-like encodings, so a polluted
// prototype or a `"0"`/`"false"` value cannot re-enable a backend-disabled
// capability (a create-gate bypass).
import { capabilityFlagFrom } from '../../registry/capability.js';

export const BOARD_CAPABILITY = 'artifacts_whiteboard';

const REASON_BY_STATE = {
    disabled_by_config: 'Whiteboards are disabled by server configuration.',
    disabled_by_license: 'Whiteboards require a license on this server.',
    dependency_missing: 'A required whiteboard dependency is missing on this server.',
    misconfigured: 'The whiteboard feature is misconfigured on this server.',
    evaluation: 'Whiteboards are in evaluation mode — boards expire automatically.',
};

const ALLOWED_AVAILABILITY = new Set(['available', 'evaluation']);
const ALLOWED_STATES = new Set(['available', 'evaluation']);

/**
 * Decide whether the user may create a board and explain why not.
 *
 * @param {Object|null} app Suite app record (availability + capabilityState).
 * @param {Record<string, boolean>} [capabilityFlags] Explicit backend flags.
 * @returns {{allowed: boolean, reason: string|null, state: string}}
 */
export function boardCreateGate(app, capabilityFlags = {}) {
    const state = String(app?.capabilityState?.state || '');
    const flag = capabilityFlagFrom(capabilityFlags, BOARD_CAPABILITY);
    const availability = String(app?.availability || '');

    if (flag === false) {
        return { allowed: false, reason: reasonFor(app, state), state: state || 'unavailable' };
    }
    if (flag === true) return { allowed: true, reason: null, state: state || 'available' };
    if (ALLOWED_AVAILABILITY.has(availability) || ALLOWED_STATES.has(state)) {
        return { allowed: true, reason: null, state: state || availability || 'available' };
    }
    return { allowed: false, reason: reasonFor(app, state), state: state || 'unavailable' };
}

function reasonFor(app, state) {
    if (state && REASON_BY_STATE[state]) return REASON_BY_STATE[state];
    const message = String(app?.capabilityState?.message || '').trim();
    if (message) return message.slice(0, 200);
    return 'Whiteboards are not enabled on this server.';
}

/**
 * Render the capability notice shown under a locked create action.
 * @param {string} reason
 * @returns {HTMLElement}
 */
export function renderCapabilityNotice(reason) {
    const notice = el('p', 'plexiboard-capability-notice');
    notice.setAttribute('role', 'note');
    notice.append(icon('lock-simple'), document.createTextNode(` ${reason}`));
    return notice;
}

/**
 * Render the New board action, with an explanation when it is unavailable.
 *
 * @param {Object} [options]
 * @param {boolean} [options.allowed]
 * @param {string|null} [options.reason]
 * @param {Function} [options.onCreate]
 * @param {string} [options.label]
 * @returns {HTMLElement}
 */
export function renderNewBoardAction({
    allowed = false,
    reason = null,
    onCreate,
    label = 'New board',
} = {}) {
    const wrap = el('div', 'plexiboard-create');
    wrap.dataset.createBoard = '';
    const cta = button(label, 'plus', allowed ? onCreate : null, 'plexiboard-create-btn');
    if (!allowed) {
        cta.disabled = true;
        cta.setAttribute('aria-disabled', 'true');
        if (reason) cta.title = reason;
    }
    wrap.appendChild(cta);
    if (!allowed && reason) wrap.appendChild(renderCapabilityNotice(reason));
    return wrap;
}

export { BOARD_CAPABILITY as boardCapabilityKey };
