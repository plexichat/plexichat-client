/**
 * PlexiBoard app entry point.
 *
 * PlexiBoard is a first-class PlexiSuite app. Its manifest lives in the shared
 * artifact-apps registry, and the whiteboard artifact remains the editing
 * surface. This module re-exports the home and workspace surfaces while keeping
 * the original ``window.openWhiteboard`` / ``window.createWhiteboard`` adapter
 * functions used by embedded artifact flows.
 */

import { artifactAppManifest } from '../artifact-apps.js';

export function manifest() {
    return artifactAppManifest('plexiboard');
}

/** Open an existing PlexiBoard whiteboard in the workspace. */
export function openWorkspace(artifact, options) {
    if (typeof window.openWhiteboard === 'function') {
        window.openWhiteboard(artifact, options);
        return true;
    }
    return false;
}

/** Create a new PlexiBoard whiteboard and open it. */
export function createAndOpen(scope, options) {
    if (typeof window.createWhiteboard === 'function') {
        window.createWhiteboard(scope, options);
        return true;
    }
    return false;
}

export * from './dom.js';
export * from './boards.js';
export * from './templates.js';
export * from './search.js';
export * from './capability.js';
export * from './workspace.js';
export * from './presence.js';
export * from './tools.js';
export * from './history.js';
export * from './readonly.js';
