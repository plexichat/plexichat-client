/**
 * PlexiBoard app home entry point.
 *
 * PlexiBoard is a first-class PlexiSuite app. Its manifest lives in the shared
 * artifact-apps registry, and the workspace is the collaborative whiteboard
 * adapter exposed as ``window.openWhiteboard`` / ``window.createWhiteboard``.
 */

import { artifactAppManifest } from '../artifact-apps.js';

export function manifest() {
    return artifactAppManifest('plexiboard');
}

/** Open an existing PlexiBoard whiteboard in the workspace. */
export function openWorkspace(artifact) {
    if (typeof window.openWhiteboard === 'function') {
        window.openWhiteboard(artifact);
        return true;
    }
    return false;
}

/** Create a new PlexiBoard whiteboard and open it. */
export function createAndOpen(scope) {
    if (typeof window.createWhiteboard === 'function') {
        window.createWhiteboard(scope);
        return true;
    }
    return false;
}
