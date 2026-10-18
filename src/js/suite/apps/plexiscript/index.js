/**
 * PlexiScript app home entry point.
 *
 * PlexiScript is a first-class PlexiSuite app. Its manifest lives in the
 * shared artifact-apps registry, and the workspace is the code editor adapter
 * exposed as ``window.openPlexiscript`` / ``window.createPlexiscript``.
 */

import { artifactAppManifest } from '../artifact-apps.js';

export function manifest() {
    return artifactAppManifest('plexiscript');
}

/** Open an existing PlexiScript file in the editor workspace. */
export function openWorkspace(artifact) {
    if (typeof window.openPlexiscript === 'function') {
        window.openPlexiscript(artifact);
        return true;
    }
    return false;
}

/** Create a new PlexiScript file and open it. */
export function createAndOpen(scope) {
    if (typeof window.createPlexiscript === 'function') {
        window.createPlexiscript(scope);
        return true;
    }
    return false;
}
