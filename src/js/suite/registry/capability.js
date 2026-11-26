/**
 * Capability resolution for the PlexiSuite registry.
 *
 * A manifest declares which backend feature an app needs; the runtime supplies
 * an overlay (availability + capability state + explicit flags). This module
 * resolves those into one stable descriptor the homes can gate on without
 * duplicating feature-flag logic. Pure data only — no window globals.
 */

import { getSuiteAppManifest } from './app-manifests.js';

export const AVAILABLE_STATES = Object.freeze(['available', 'evaluation']);

const DEFAULT_REASONS = {
    disabled_by_config: 'This app is disabled by server configuration.',
    disabled_by_license: 'This app requires a license on this server.',
    dependency_missing: 'A required dependency for this app is missing.',
    misconfigured: 'This app is misconfigured on this server.',
    unavailable: 'This app is not enabled on this server.',
};

function stateName(value) {
    const state = String(value || '').trim();
    return state || 'unavailable';
}

/**
 * Normalize a capability flag supplied by a runtime overlay.
 *
 * Overlays are usually decoded from JSON, where a disabled capability is just
 * as likely to arrive as `0` or `"false"` as it is to arrive as real `false`.
 * Treating every non-`false` value as "not explicitly disabled" lets a
 * false-like value silently re-enable an app that the backend disabled — a
 * capability-check bypass. Normalize the common encodings, and fail closed for
 * unexpected values instead of allowing them to force an enable.
 *
 * @param {unknown} value
 * @returns {boolean|undefined} An explicit flag, or `undefined` when absent.
 */
export function normalizeCapabilityFlag(value) {
    if (value === undefined || value === null) return undefined;
    if (value === true) return true;
    if (value === false) return false;
    if (typeof value === 'number') return value > 0;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true' || normalized === '1') return true;
        if (normalized === 'false' || normalized === '0' || normalized === 'no'
            || normalized === 'off' || normalized === '') return false;
        return false; // Unrecognized flag text: fail closed.
    }
    return false; // Unexpected object/array: fail closed.
}

/**
 * Read a capability flag by own property only, so a polluted prototype cannot
 * invent an allow (or a deny) for a capability the overlay never set.
 *
 * @param {unknown} flags
 * @param {string|null} key
 * @returns {boolean|undefined}
 */
export function capabilityFlagFrom(flags, key) {
    if (!key || !flags || typeof flags !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(flags, key)) return undefined;
    return normalizeCapabilityFlag(flags[key]);
}

/**
 * Resolve an app's capability from its manifest plus a runtime overlay.
 *
 * @param {string} appId
 * @param {{availability?: string, state?: string, message?: string, flags?: Record<string, boolean>}} [overlay]
 * @returns {{appId:string, feature:string|null, state:string, allowed:boolean, reason:string|null}}
 */
export function resolveAppCapability(appId, overlay = {}) {
    const source = overlay && typeof overlay === 'object' ? overlay : {};
    const manifest = getSuiteAppManifest(appId);
    const feature = manifest?.capability ?? null;
    const state = stateName(source.state ?? source.capabilityState);
    const availability = String(source.availability || '');
    const flag = capabilityFlagFrom(source.flags, feature);

    let allowed;
    if (flag === false) allowed = false;
    else if (flag === true) allowed = true;
    else allowed = AVAILABLE_STATES.includes(state) || AVAILABLE_STATES.includes(availability);

    const reason = allowed ? null : reasonFor(source, state);
    return { appId, feature, state, allowed, reason };
}

function reasonFor(overlay, state) {
    const message = String(overlay.message || '').trim();
    if (message) return message.slice(0, 200);
    return DEFAULT_REASONS[state] || DEFAULT_REASONS.unavailable;
}

/**
 * Which scopes an app may create in, given the resolved capability and an
 * optional set of scopes the current conversation/server actually supports.
 * Never returns scopes the manifest does not declare.
 */
export function availableCreateScopes(appId, capability, supportedScopes = []) {
    const manifest = getSuiteAppManifest(appId);
    if (!manifest || !capability?.allowed) return [];
    const supported = new Set(Array.isArray(supportedScopes) ? supportedScopes : []);
    return manifest.scopes.filter((scope) => supported.size === 0 || supported.has(scope));
}

/** True when an app manifest declares the given artifact type. */
export function appSupportsArtifact(appId, artifactType) {
    const manifest = getSuiteAppManifest(appId);
    return Boolean(manifest?.artifactTypes?.includes(artifactType));
}
