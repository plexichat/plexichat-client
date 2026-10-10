/**
 * PlexiScribe app home entry point.
 *
 * PlexiScribe is a first-class PlexiSuite app. Its manifest (label, tagline,
 * feature list, onboarding steps) lives in the shared artifact-apps registry,
 * and the workspace is the live collaborative editor adapter exposed as
 * ``window.openPlexiscribe`` / ``window.createPlexiscribe``. This module wires
 * the two together so the launcher can render a real home (onboarding +
 * template gallery + document list) and open the editor workspace.
 */

import { artifactAppManifest } from '../artifact-apps.js';

export function manifest() {
    return artifactAppManifest('plexiscribe');
}

/** Open an existing PlexiScribe document in the editor workspace. */
export function openWorkspace(artifact) {
    if (typeof window.openPlexiscribe === 'function') {
        window.openPlexiscribe(artifact);
        return true;
    }
    return false;
}

/** Create a new PlexiScribe document and open it. */
export function createAndOpen(scope) {
    if (typeof window.createPlexiscribe === 'function') {
        window.createPlexiscribe(scope);
        return true;
    }
    return false;
}
