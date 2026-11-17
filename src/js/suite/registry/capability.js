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
 * Resolve an app's capability from its manifest plus a runtime overlay.
 *
 * @param {string} appId
 * @param {{availability?: string, state?: string, message?: string, flags?: Record<string, boolean>}} [overlay]
 * @returns {{appId:string, feature:string|null, state:string, allowed:boolean, reason:string|null}}
 */
export function resolveAppCapability(appId, overlay = {}) {
    const manifest = getSuiteAppManifest(appId);
    const feature = manifest?.capability ?? null;
    const state = stateName(overlay.state ?? overlay.capabilityState);
    const availability = String(overlay.availability || '');
    const flag = feature ? overlay.flags?.[feature] : undefined;

    let allowed;
    if (flag === false) allowed = false;
    else if (flag === true) allowed = true;
    else allowed = AVAILABLE_STATES.includes(state) || AVAILABLE_STATES.includes(availability);

    const reason = allowed ? null : reasonFor(overlay, state);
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
