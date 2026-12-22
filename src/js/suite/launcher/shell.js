import { renderArtifactDomainView } from './domain-items.js';
import { renderDomainItems } from './domain-items.js';
import { renderRecent } from './home-view.js';
import { isAppOpenable } from './ui.js';
import { createIcon } from './ui.js';
import { setStatus } from './ui.js';
import { setContainerLoading } from './ui.js';
import { cancelSearchDebounce } from './ui.js';
import { elements } from './ui.js';
import { resolveSwitcherFocusTarget } from './switcher-focus.js';
import { unregisterHistoryDismiss } from '../../ui/history-dismiss.js';
import { filterArtifactDomainItems } from './filters.js';
// Suite shell chrome: hash updates, workspace mode, the switcher popover,
// closing the shell, and restoring chat context behind it.

import { ctx } from './context.js';

import {
    searchSuite,
} from '../../api/suite.js';

import {
    getArtifact,
} from '../../api/artifacts.js';

import {
    createStashCollection,
    createStashItem,
    getStashCollections,
    uploadStashFile,
} from '../../api/stash.js';

import {
    createSumWorkbook,
    downloadSumWorkbookFile,
} from '../../api/sum.js';

import {
} from '../apps/plexisum/workspace.js';

import {
} from '../apps/plexistash/workspace.js';

import {
} from '../apps/plexistash/upload.js';

import {
} from '../apps/plexistash/viewer.js';

import {
    mountArtifactWorkspace,
} from '../shared/artifact-workspace.js';

import {
} from '../apps/plexistash/stash-home.js';

import {
    mountLocalPlexisum,
} from '../apps/plexisum/local-viewer.js';

import {
} from '../apps/artifact-apps.js';

import {
    getSuiteAppManifest,
} from '../registry/app-manifests.js';

import {
    currentChatContext,
    parseSuiteHash,
    suiteHash,
    suiteHomeHash,
} from '../shared/navigation.js';

import {
    ARTIFACT_DOMAIN_APPS,
    DOMAIN_SEARCH_APPS,
} from './catalog.js';

import {
    initialSuiteHash,
    state,
    searchGate,
} from './state.js';

import {
} from './filters.js';

import {
} from './ui.js';


import {
} from './home-view.js';

import {
    loadDomainHome,
    renderAppHome,
    renderUniversalHome,
    renderError,
    base64ToBytes,
    loadSuiteData,
} from './domain-view.js';

import {
    filterByText,
} from '../shared/search.js';


export function updateHash(appId = null, objectId = null) {
    const existingRoute = parseSuiteHash();
    const context = {
        serverId: existingRoute?.serverId || currentChatContext().serverId,
        channelId: existingRoute?.channelId || currentChatContext().channelId,
        conversationId: existingRoute?.conversationId || currentChatContext().conversationId,
    };
    const hash = appId
        ? suiteHash({
            appId,
            objectId,
            context,
            returnPath: existingRoute?.returnPath,
        })
        : suiteHomeHash({
            context,
            returnPath: existingRoute?.returnPath,
        });
    window.history.pushState(
        { suiteApp: appId, suiteObject: objectId },
        '',
        `${window.location.pathname}${window.location.search}${hash}`,
    );
}

// Domain workspaces (PlexiSum / PlexiStash) fill the viewport instead of
// sitting inside the scrollable launcher page. The shell switches to a fixed
// flex column so the workspace host gets a real height (a spreadsheet canvas
// must not collapse to a 320px strip inside an auto-height page).
export function setWorkspaceMode(active) {
    const shell = document.getElementById('plexisuite-shell');
    if (shell) shell.classList.toggle('plexisuite-workspace-mode', Boolean(active));
}

// The standalone suite shell (suite.html) owns the whole browser viewport and
// has no chat DOM to restore. "Closing the suite" there means navigating to
// the Plexichat app page.
export function isStandaloneSuitePage() {
    return typeof document !== 'undefined'
        && document.body?.classList.contains('suite-page') === true;
}

export function showSuiteShell() {
    const { shell, chat, launcherButton } = elements();
    if (!shell) return;
    shell.classList.remove('hidden');
    shell.setAttribute('aria-hidden', 'false');
    chat?.classList.add('hidden');
    chat?.setAttribute('aria-hidden', 'true');
    // The visible view owns the document's single main landmark and the skip
    // link target: chat is hidden behind the suite shell, so point the skip
    // link at the suite view's main landmark instead of the hidden chat main.
    if (chat) {
        document.querySelector('.skip-link')?.setAttribute('href', '#plexisuite-shell');
    }
    launcherButton?.setAttribute('aria-expanded', 'true');
}

export function handleSwitcherKeydown(event) {
    const { switcher } = elements();
    if (!switcher || switcher.classList.contains('hidden')) return;
    const items = [...switcher.querySelectorAll('.plexisuite-switcher-item:not([disabled])')];
    if (event.key === 'Escape') {
        event.preventDefault();
        closeSwitcher();
        return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1 + items.length) % items.length;
    if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    items[next]?.focus();
}

export function closeSwitcher(restoreFocus = true) {
    const { switcher, switcherButton } = elements();
    const wasOpen = switcher && !switcher.classList.contains('hidden');
    switcher?.classList.add('hidden');
    switcherButton?.setAttribute('aria-expanded', 'false');
    // Drop the Back guard on every close path (Escape, toggle, item pick,
    // route change): its marker entry is popped without replaying
    // navigation. On a Back dismissal the guard has already cleared the
    // registry, so this is a no-op there.
    unregisterHistoryDismiss('suite-switcher');
    const previous = state.switcherPreviousFocus;
    state.switcherPreviousFocus = null;
    if (restoreFocus && wasOpen) {
        // A route change can detach, disable or hide the opener while the
        // switcher is open. A bare `previous.focus()` on that stale node
        // strands keyboard users on <body>. Validate it with the full guard
        // set, then hand focus to the still-connected switcher button (or the
        // first visible body control) -- never to a dead node.
        const target = resolveSwitcherFocusTarget(previous, document, switcherButton, switcher);
        if (target && typeof target.focus === 'function') target.focus();
    }
}

export function restoreChatContext(route) {
    if (!route) return;
    const serverId = route.serverId;
    const channelId = route.channelId || route.conversationId;

    // Start the callback in a promise microtask: Promise.resolve(fn()) still
    // evaluates fn() synchronously and would leak a throwing chat adapter.
    void Promise.resolve().then(async () => {
        // Chat-side restoration (selectServer/autoOpenLastChat) records its own
        // history entries. Those would stack on top of the suite exit entry
        // pushed by pushSuiteExitLocation(), so browser Back would reopen chat
        // home instead of the Suite app the user just left. Redirect pushes to
        // replaces for the duration of the restoration only.
        const originalPushState = window.history.pushState;
        // Named at this scope, not on the function expression: the finally
        // block below compares against it, and a function expression's own
        // name is only visible inside itself (the old form threw a
        // ReferenceError on every exit).
        const replaceOnlyPushState = function (...args) {
            return window.history.replaceState.apply(window.history, args);
        };
        window.history.pushState = replaceOnlyPushState;
        try {
            if (!channelId) {
                // The Suite route carried no chat context (e.g. a cold deep link
                // into an app before any channel was selected). Restore the last
                // chat instead of dropping the user onto a blank surface.
                if (typeof window.autoOpenLastChat === 'function') {
                    await window.autoOpenLastChat();
                } else if (typeof window.selectServer === 'function') {
                    await window.selectServer('home', false);
                }
                return;
            }
            if (serverId && typeof window.selectServer === 'function') {
                await window.selectServer(serverId, false);
            } else if (typeof window.selectServer === 'function') {
                await window.selectServer('home', false);
            }
            if (typeof window.selectChannel === 'function') {
                await window.selectChannel(channelId);
            }
        } finally {
            // Only unwrap while our patch is still installed: if another
            // subsystem swapped pushState meanwhile, leave theirs in place.
            if (window.history.pushState === replaceOnlyPushState) {
                window.history.pushState = originalPushState;
            }
        }
    }).catch((error) => {
        console.warn('Could not restore chat context:', error);
    });
}

export function pushSuiteExitLocation(route) {
    if (route?.returnPath) {
        window.history.pushState({}, '', route.returnPath);
    } else {
        // The explicit header action is an exit to Plexichat, not merely
        // a visual close. Do not leave a Suite hash in the address bar.
        window.history.pushState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

export function closeSuiteShell(updateLocation = true) {
    // Standalone suite shell: exiting to Plexichat is a real page navigation.
    if (isStandaloneSuitePage()) {
        window.location.href = '/app';
        return;
    }
    state.routeGeneration += 1;
    const { shell, chat, launcherButton } = elements();
    const route = parseSuiteHash();
    closeSwitcher();
    shell?.classList.add('hidden');
    shell?.setAttribute('aria-hidden', 'true');
    chat?.classList.remove('hidden');
    chat?.setAttribute('aria-hidden', 'false');
    if (chat) {
        document.querySelector('.skip-link')?.setAttribute('href', '#main-content');
    }
    launcherButton?.setAttribute('aria-expanded', 'false');
    state.activeAppId = null;
    restoreChatContext(route);
    if (updateLocation) {
        pushSuiteExitLocation(route);
    }
}

// When the dedicated editor (opened from a Suite artifact workspace) closes
// while a Suite deep link is still in the address bar, drop the stale Suite
// route so the URL matches the UI the user is actually looking at.
export function resetEmbeddedArtifactHash() {
    const route = parseSuiteHash();
    if (!route?.appId) return;
    pushSuiteExitLocation(route);
}

