/**
 * Suite registry → app-card view models.
 *
 * The registry is declarative data; this module turns it into the bounded view
 * model the suite home renders: a real description, a capability hint, and an
 * explicit enabled flag that combines server availability with capability
 * flags. Pure functions only, so the home polish is unit-testable without DOM.
 */

import { PLEXISUITE_APP_MANIFESTS } from './app-manifests.js';
import { artifactAppManifest } from '../apps/artifact-apps.js';
import { capabilityFlagFrom } from './capability.js';

/**
 * Hard ceiling on how many app cards one grid may build. The catalog is
 * normally the small frozen manifest list, but the renderer also accepts a
 * caller-supplied list. Without a bound, a poisoned or oversized catalog would
 * turn into an unbounded number of view models and DOM nodes.
 */
export const MAX_SUITE_APP_CARDS = 64;

/** Bound on any single string copied out of app metadata. */
const MAX_METADATA_LENGTH = 240;

function boundedText(value, max = MAX_METADATA_LENGTH) {
    if (value === undefined || value === null) return '';
    return String(value).slice(0, max);
}

const CAPABILITY_HINTS = {
    disabled_by_config: 'Disabled by config',
    disabled_by_license: 'Requires a license',
    dependency_missing: 'Dependency missing',
    misconfigured: 'Misconfigured',
};

/** App description: registry description, then artifact-app description/tagline. */
export function appDescription(app) {
    const artifact = artifactAppManifest(app?.id);
    const description = app?.description || artifact?.description || artifact?.tagline
        || 'A PlexiSuite app.';
    return boundedText(description);
}

/** A short capability/availability hint for the card. */
export function capabilityHintFor(app) {
    const state = String(app?.capabilityState?.state || '');
    const availability = String(app?.availability || '');
    if (state === 'evaluation' || availability === 'evaluation') return 'Evaluation mode';
    if (CAPABILITY_HINTS[state]) return CAPABILITY_HINTS[state];
    if (state === 'available' || availability === 'available') {
        return app?.capability ? 'Ready' : 'Core app';
    }
    if (availability === 'offline') return 'Local catalog';
    if (availability === 'unavailable') return 'Unavailable';
    return app?.capability ? 'Requires capability' : 'Ready';
}

/**
 * Build the card view model for one app.
 * @param {Object} app
 * @param {Record<string, boolean>} [capabilities] Backend capability flags.
 */
export function buildAppCardViewModel(app, capabilities = {}) {
    const artifact = artifactAppManifest(app?.id);
    const capability = app?.capability || artifact?.capability || null;
    const availability = String(app?.availability || '');
    const state = String(app?.capabilityState?.state || '');
    const availabilityKnown = Boolean(availability);
    const openable = !availabilityKnown
        || availability === 'available'
        || availability === 'evaluation'
        || state === 'evaluation'
        || (availability === 'offline' && app?.offlineReady === true);
    // Only an explicit, recognized false may disable a capability. Read the
    // flag as an own property so a polluted prototype cannot bypass the gate,
    // and normalize false-like JSON values (0, "false", ...) before comparing.
    const flag = capabilityFlagFrom(capabilities, capability);
    const capabilityAllows = !capability || flag !== false;
    return {
        id: boundedText(app?.id, 64),
        label: boundedText(app?.label || app?.id, 120),
        fullLabel: boundedText(app?.fullLabel || app?.label, 120),
        icon: boundedText(app?.icon || artifact?.icon || 'squares-four', 64).replace(/^ph-/, ''),
        color: boundedText(app?.color || app?.id || 'default', 64),
        description: appDescription(app),
        capability,
        capabilityHint: capabilityHintFor(app),
        enabled: Boolean(openable && capabilityAllows),
        activationHint: 'Enter or Space to open',
    };
}

/** Build card view models for a list of apps (defaults to the full catalog). */
export function suiteAppCardViewModels(apps = PLEXISUITE_APP_MANIFESTS, capabilities = {}) {
    const source = Array.isArray(apps) ? apps : [];
    return source.slice(0, MAX_SUITE_APP_CARDS)
        .map((app) => buildAppCardViewModel(app, capabilities));
}
