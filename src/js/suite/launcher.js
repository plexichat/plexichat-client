// Suite launcher entry point.
//
// The routing, shell chrome, creation flows, item rendering and data loading
// all live in ./launcher/*.js. Those modules call back into each other through
// ./launcher/context.js, filled once below, which keeps the mutual calls
// (a home renders, a card opens a home, an exit needs the shell) cycle-free.

import { ctx } from './launcher/context.js';
import {
    createDomainItem,
    createStashCollectionFlow,
    openArtifactWorkspace,
    openStashCreator,
} from './launcher/creators.js';
import { loadDomainHome, renderError } from './launcher/domain-view.js';
import { openLocalPlexisumFile, resyncWorkbookFromServer } from './launcher/local-files.js';
import { init, openAppHome, openSuiteHome } from './launcher/router.js';
import { closeSuiteShell, setWorkspaceMode, updateHash } from './launcher/shell.js';

// Side-effect imports: the app workspaces, uploaders and viewers each register
// their mount function on window when they evaluate.
import './apps/plexistash/stash-home.js';
import './apps/plexistash/upload.js';
import './apps/plexistash/viewer.js';
import './apps/plexistash/workspace.js';
import './apps/plexisum/workspace.js';
import './apps/artifact-apps.js';

Object.assign(ctx, {
    createDomainItem,
    createStashCollectionFlow,
    loadDomainHome,
    openAppHome,
    openArtifactWorkspace,
    openLocalPlexisumFile,
    openStashCreator,
    openSuiteHome,
    renderError,
    resyncWorkbookFromServer,
    setWorkspaceMode,
    updateHash,
});

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}

window.openSuiteHome = openSuiteHome;
window.closeSuiteShell = closeSuiteShell;
window.initSuiteLauncher = init;

export { init as initSuiteLauncher, openSuiteHome, closeSuiteShell };
