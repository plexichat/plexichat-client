/**
 * Lazy PlexiSuite launcher adapter for the chat shell.
 *
 * entry-main.js used to import suite/launcher.js statically. That pulled the
 * whole Suite graph -- launcher core, the PlexiStash uploader/viewer/workspace,
 * and the PlexiSum workspace plus its formula engine -- into every chat page
 * load, even though the Suite is a separate view (/suite) reached only through
 * a deep link or the launcher button. entry-suite.js still imports the launcher
 * directly, so the standalone Suite page keeps its synchronous bootstrap.
 *
 * This module publishes the launcher's window globals synchronously, so callers
 * that probe for openSuiteHome/closeSuiteShell keep working, but fetches the
 * launcher chunk only when a Suite destination is actually requested.
 *
 * The Suite artifact workspace uses window.ArtifactPanel synchronously, so the
 * panel chunk is fetched just before the launcher chunk.
 */

import { loadArtifactPanel } from './lazy-artifact-panel.js';

const SUITE_APPS = new Set([
    'plexichat',
    'plexiscribe',
    'plexiscript',
    'plexiboard',
    'plexistash',
    'plexisum',
]);

let pending = null;

function loadSuite() {
    if (!pending) {
        pending = loadArtifactPanel()
            .then(() => import('./suite/launcher.js'))
            .catch((error) => {
            pending = null; // retry after a transient chunk-load failure
            throw error;
        });
    }
    return pending;
}

/** True when a hash actually targets a Suite view (not a chat route). */
function isSuiteHash(hash) {
    const value = String(hash == null ? '' : hash).replace(/^#/, '');
    if (!value) return false;
    const params = new URLSearchParams(value);
    return params.get('suite') === 'home'
        || SUITE_APPS.has(params.get('app'))
        || SUITE_APPS.has(params.get('suite'));
}

// Published at module evaluation: bootstrap, deep links and shell code that
// guard on these globals must see functions before a chunk has been fetched.
// The real launcher overwrites each global when it evaluates.
window.openSuiteHome = (...args) => loadSuite().then((m) => m.openSuiteHome(...args));
window.closeSuiteShell = (...args) => loadSuite().then((m) => m.closeSuiteShell(...args));
window.initSuiteLauncher = (...args) => loadSuite().then((m) => m.initSuiteLauncher(...args));

// A Suite deep link must load the launcher even though the caller only changed
// location.hash (artifact cards do exactly that). The captured hash is set by
// suite-hash-capture.js before any module evaluates.
if (typeof window !== 'undefined') {
    if (isSuiteHash(window.PLEXISUITE_INITIAL_HASH || window.location.hash)) {
        void loadSuite();
    }
    window.addEventListener('hashchange', () => {
        if (isSuiteHash(window.location.hash)) void loadSuite();
    });
    // The launcher button's own listener is installed by launcher.init(); make
    // sure the chunk exists before that click so navigation is never dropped.
    if (typeof document !== 'undefined') {
        document.addEventListener('click', (event) => {
            if (!(event.target && typeof event.target.closest === 'function'
                && event.target.closest('#plexisuite-home-btn'))) {
                return;
            }
            // The button's own listener lives in the launcher chunk (see
            // suite/launcher/router.js init), and a listener installed while
            // this click is already dispatching never sees it: the first click
            // fetched the chunk and then went nowhere. The chat shell's
            // destination for this button is the standalone Suite page, so go
            // there from here, where the click is being captured.
            if (window.location.pathname !== '/suite') {
                window.location.href = '/suite';
            }
            void loadSuite();
        }, true);
    }
}

export { loadSuite, isSuiteHash };
