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
    return String(description).slice(0, 240);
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
    const capabilityAllows = !capability || capabilities[capability] !== false;
    return {
        id: String(app?.id || ''),
        label: String(app?.label || app?.id || ''),
        fullLabel: String(app?.fullLabel || app?.label || ''),
        icon: String(app?.icon || artifact?.icon || 'squares-four').replace(/^ph-/, ''),
        color: String(app?.color || app?.id || 'default'),
        description: appDescription(app),
        capability,
        capabilityHint: capabilityHintFor(app),
        enabled: Boolean(openable && capabilityAllows),
        activationHint: 'Enter or Space to open',
    };
}

/** Build card view models for a list of apps (defaults to the full catalog). */
export function suiteAppCardViewModels(apps = PLEXISUITE_APP_MANIFESTS, capabilities = {}) {
    return (Array.isArray(apps) ? apps : [])
        .map((app) => buildAppCardViewModel(app, capabilities));
}
