/**
 * Lazy artifact-panel adapter for the chat shell.
 *
 * artifact-panel.js used to be a static import of entry-main.js. That placed
 * the draggable/resizable modal shell -- ~34 KB of code plus its inlined
 * stylesheet -- on the chat critical path, although the panel is only opened
 * from the artifact editors (PlexiScript, PlexiScribe, Whiteboard) and the
 * Suite artifact workspace. All of those consumers are already lazy chunks.
 *
 * This module fetches the panel chunk on first use and caches the promise.
 * The editor and Suite loaders await it before importing their own chunk, so
 * window.ArtifactPanel is the real implementation by the time a view opens;
 * the standalone Suite entry keeps a synchronous import of the view.
 */

let pending = null;

function loadArtifactPanel() {
    if (!pending) {
        pending = import('./artifact-panel.js').catch((error) => {
            pending = null; // retry after a transient chunk-load failure
            throw error;
        });
    }
    return pending;
}

export { loadArtifactPanel };
