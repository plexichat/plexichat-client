import { showSuiteShell } from './shell.js';
import { resetEmbeddedArtifactHash } from './shell.js';
import { isStandaloneSuitePage } from './shell.js';
import { handleSwitcherKeydown } from './shell.js';
import { closeSwitcher } from './shell.js';
import { handleHistoryPop, registerHistoryDismiss } from '../../ui/history-dismiss.js';
import { renderArtifactDomainView } from './domain-items.js';
import { renderDomainItems } from './domain-items.js';
import { renderRecent } from './home-view.js';
import { isAppOpenable } from './ui.js';
import { createIcon } from './ui.js';
import { setStatus } from './ui.js';
import { setContainerLoading } from './ui.js';
import { cancelSearchDebounce } from './ui.js';
import { captureGridCardFocus } from './ui.js';
import { restoreGridCardFocus } from './ui.js';
import { getSearchController } from './search-controller.js';
import { elements } from './ui.js';
import { filterArtifactDomainItems } from './filters.js';
// Suite routing: the home and app entry points, the app switcher, search, hash
// changes, and the initial bootstrap that binds the shell.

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

import {
    createDomainItem,} from './creators.js';
import {
    updateHash,} from './shell.js';

export async function openSuiteHome(appId = null, selectedItem = null, updateLocation = true) {
    try {
        await openSuiteHomeInner(appId, selectedItem, updateLocation);
    } catch (err) {
        // Callers use `void openSuiteHome(...)` so a rejection would surface as
        // an unhandled error. Recover to the universal home instead of leaving
        // the shell stuck on a broken app destination.
        console.error('openSuiteHome failed:', err);
        state.activeAppId = null;
        const routeUi = elements();
        setContainerLoading(routeUi.recentGrid, false);
        routeUi.recentGrid?.setAttribute('aria-busy', 'false');
        if (typeof renderUniversalHome === 'function') renderUniversalHome();
        window.showToast('Could not open this app. Please try again.', 'error');
    }
}

export async function openSuiteHomeInner(appId = null, selectedItem = null, updateLocation = true) {
    // Invalidate any universal search render before changing destinations.
    // Otherwise an obsolete request can leave a spinner or aria-busy state on
    // the next app home after its finally block correctly ignores stale data.
    state.searchRequestSeq += 1;
    cancelSearchDebounce();
    const routeUi = elements();
    setContainerLoading(routeUi.recentGrid, false);
    routeUi.recentGrid?.setAttribute('aria-busy', 'false');
    if (appId && !getSuiteAppManifest(appId)) {
        // Unknown app ids must never silently drop the user back into chat:
        // render the Suite home (the standalone shell keeps its chrome).
        state.activeAppId = null;
        if (!isStandaloneSuitePage()) window.closeSuiteShell(false);
        renderUniversalHome();
        window.showToast('Unknown PlexiSuite app — showing the Suite home instead.', 'warning');
        return;
    }
    const routeGeneration = ++state.routeGeneration;
    // Claim the route before any await. The data loader uses this state to
    // avoid presenting the universal home over a requested app destination.
    state.activeAppId = appId;
    showSuiteShell();
    closeSwitcher();
    // The search box is shared across apps; clear a stale query so it does
    // not silently filter the newly opened app's domain list.
    const searchInput = elements().search;
    if (searchInput && searchInput.value) {
        searchInput.value = '';
    }
    if (updateLocation) updateHash(appId, selectedItem?.id || null);

    if (!state.initialized) {
        if (!state.activeAppId) renderUniversalHome();
        if (!state.suiteDataPromise) {
            state.suiteDataPromise = loadSuiteData().finally(() => {
                state.suiteDataPromise = null;
            });
        }
        await state.suiteDataPromise;
    }
    if (routeGeneration !== state.routeGeneration) return;
    if (appId) {
        const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
        if (appId === 'plexichat') {
            window.closeSuiteShell(updateLocation);
            if (!updateLocation) {
                // Browser back/forward should land on the canonical chat URL;
                // the restored server/channel context is applied by
                // restoreChatContext(), not encoded in an unknown hash.
                window.history.replaceState(
                    {},
                    '',
                    `${window.location.pathname}${window.location.search}`,
                );
            }
            return;
        }
        if (!isAppOpenable(app)) {
            window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
            renderUniversalHome();
            window.showToast(`${app?.label || 'This app'} is currently unavailable.`, 'warning');
            return;
        }
        renderAppHome(appId, selectedItem, routeGeneration);
        if (routeGeneration !== state.routeGeneration) return;
    } else renderUniversalHome();
}

export function openAppHome(appId, selectedItem = null) {
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;
    if (!isAppOpenable(app)) {
        window.showToast(`${app.label} is currently unavailable.`, 'warning');
        return;
    }
    if (appId === 'plexichat') {
        // closeSuiteShell() both records the suite exit history entry and
        // restores the chat context (restoreChatContext); an explicit
        // selectServer() here would push a duplicate /app entry on top and
        // break browser Back back into the Suite app.
        //
        // Close the switcher first: its Back guard pops its marker with
        // history.back(), and that pop removes whichever entry is current
        // when it lands. Landing after the exit entry was pushed removed the
        // exit entry itself, so Back from chat stayed on /app instead of
        // reopening the Suite app. Let the pop settle, then exit.
        closeSwitcher();
        setTimeout(() => window.closeSuiteShell(), 0);
        return;
    }
    void openSuiteHome(appId, selectedItem);
}

export function renderSwitcher() {
    const { switcher, switcherButton } = elements();
    if (!switcher) return;
    state.switcherPreviousFocus = document.activeElement;
    switcher.innerHTML = '';
    for (const app of state.apps) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'plexisuite-switcher-item';
        item.setAttribute('role', 'menuitem');
        item.append(createIcon(app.icon));
        const label = document.createElement('span');
        label.textContent = app.label;
        item.appendChild(label);
        if (isAppOpenable(app)) {
            // Close the switcher before navigating: its Back guard pops its
            // marker with history.back(), and a pop that lands after the
            // route entry was pushed removes that entry, leaving the URL on
            // the route the user just left. Let the pop settle first.
            item.addEventListener('click', () => {
                closeSwitcher();
                setTimeout(() => openAppHome(app.id), 0);
            });
        } else {
            item.disabled = true;
            item.setAttribute('aria-disabled', 'true');
        }
        switcher.appendChild(item);
    }
    switcher.classList.remove('hidden');
    switcherButton?.setAttribute('aria-expanded', 'true');
    // Arm the Back guard on reveal: Back closes the switcher (restoring
    // focus like Escape, via closeSwitcher) instead of replaying the suite
    // hash route underneath it. closeSwitcher unregisters on every close.
    registerHistoryDismiss('suite-switcher', () => closeSwitcher());
    switcher.querySelector('.plexisuite-switcher-item:not([disabled])')?.focus();
}

export async function handleSearch(event) {
    const query = event.target.value.trim().toLowerCase();
    const requestSeq = ++state.searchRequestSeq;
    const { recentGrid, recentStatus, recentTitle } = elements();

    if (DOMAIN_SEARCH_APPS.includes(state.activeAppId)) {
        // This branch filters already-loaded in-memory items for instant
        // feedback. Domain apps additionally fire a debounced server-side
        // title search so results are not limited to the first loaded page.
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        const app = getSuiteAppManifest(state.activeAppId);
        if (app) recentTitle.textContent = app.label || 'Search results';
        if (state.activeAppId === 'plexisum' || state.activeAppId === 'plexistash') {
            const appId = state.activeAppId;
            renderDomainItems(appId, filterByText(state[appId === 'plexistash' ? 'stash' : 'sum'].items, query, [
                'title',
                'description',
                'item_type',
                'scope',
                'tags',
                'current_revision',
            ]), state[appId === 'plexistash' ? 'stash' : 'sum'].hasMore);
            cancelSearchDebounce();
            const searchController = getSearchController();
            const outcome = await searchController.run(async () => {
                await loadDomainHome(appId, null, state.routeGeneration, query);
                return { ok: true };
            }, 250);
            if (outcome?.cancelled) return;
            if (requestSeq !== state.searchRequestSeq || state.activeAppId !== appId) return;
            return;
        }
        const source = state.artifactItems[state.activeAppId] || [];
        renderArtifactDomainView(
            state.activeAppId,
            filterArtifactDomainItems(state.activeAppId, source, query),
            query,
        );
        return;
    }

    const filteredApps = state.apps.filter((app) => app.label.toLowerCase().includes(query));
    document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
        card.classList.toggle('hidden', Boolean(query) && !filteredApps.some((app) => app.id === card.dataset.appId));
    });

    if (!query) {
        cancelSearchDebounce();
        getSearchController().cancel();
        document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
            card.classList.remove('hidden');
        });
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        renderUniversalHome();
        return;
    }

    cancelSearchDebounce();
    // Debounce the request and abort any older in-flight search so a stale
    // result can never repaint the grid while the user is still typing.
    const searchController = getSearchController();
    const outcome = await searchController.run(async ({ signal }) => {
        const result = await searchSuite(query);
        return { result, aborted: signal.aborted };
    }, 200);
    if (outcome?.cancelled || outcome?.aborted || !outcome?.result) return;
    const result = outcome.result;
    if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;

    // The loading wipe and landing rebuild below replace every card node,
    // so a card the user Tabbed onto during the debounce/flight window
    // would be detached and focus dumped on <body>. Capture its item id
    // and park focus on the search field that owns the grid; the success
    // branch restores it, no-match/error stay parked. Focus outside the
    // grid is never captured or stolen.
    const focusBeforeLanding = captureGridCardFocus(recentGrid);
    if (focusBeforeLanding) elements().search?.focus?.();

    recentTitle.textContent = 'Search results';
    setStatus(recentStatus, 'Searching PlexiSuite...');
    setContainerLoading(recentGrid, true, 'Searching PlexiSuite...');
    try {
        if (result?.error) {
            renderError(recentGrid, result.error.message || 'Search is unavailable.', () => {
                void handleSearch({ target: elements().search });
            });
            setStatus(recentStatus, 'Search unavailable', 'alert');
            return;
        }
        const items = Array.isArray(result?.items) ? result.items : [];
        renderRecent(items);
        // Only while focus is still parked on the field: focus the user
        // moved elsewhere during the flight is theirs.
        if (focusBeforeLanding && document.activeElement === elements().search) {
            restoreGridCardFocus(recentGrid, focusBeforeLanding);
        }
        setStatus(recentStatus, `${items.length} result${items.length === 1 ? '' : 's'}`);
    } catch (error) {
        if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;
        renderError(recentGrid, error.message || 'Search is unavailable.', () => {
            void handleSearch({ target: elements().search });
        });
        setStatus(recentStatus, 'Search unavailable', 'alert');
    } finally {
        if (requestSeq === state.searchRequestSeq && state.activeAppId === null) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

// Landing href of the last popstate the history guard consumed, so its
// paired hashchange (fired by some engines even when the fragment did not
// change, and not at all by others) can be suppressed exactly once.
let guardedPopHref = null;

export function handleHashChange(event) {
    // A guarded marker pop belongs to the switcher, not to suite routing:
    // consume it here (the standalone page has no other popstate listener;
    // on the embedded chat page the shell listener dedupes via the shared
    // guard). Popstate only -- a hashchange is a real route traversal (the
    // marker copies the current URL, so dismissing it changes no fragment)
    // and must keep routing, which closes the switcher through
    // openSuiteHome. The one exception is the hashchange paired with a
    // consumed popstate at the same href, suppressed below.
    if (event?.type === 'popstate' && handleHistoryPop(event)) {
        guardedPopHref = window.location.href;
        return;
    }
    if (event?.type === 'hashchange') {
        const paired = guardedPopHref !== null && window.location.href === guardedPopHref;
        guardedPopHref = null;
        if (paired) return;
    }
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    const route = parseSuiteHash();
    if (!route) {
        // The standalone suite shell has no chat to fall back to; an emptied
        // or unrecognized hash lands on the Suite home instead.
        if (isStandaloneSuitePage()) {
            void openSuiteHome();
            return;
        }
        window.closeSuiteShell(false);
        return;
    }
    void openSuiteHome(
        route.appId,
        route.objectId ? { id: route.objectId } : null,
        false,
    );
}

/**
 * Resolve a create-action string to an executable creator, using an
 * extensible registry so suite apps can wire their own create handlers
 * without editing the launcher's dispatch ladder.
 *
 * Returns a function to invoke for a known action, the string 'loading'
 * when the editor adapter hasn't finished loading yet, or null when no
 * handler is registered (caller surfaces a "not wired yet" toast).
 */
export function resolveSuiteCreator(createAction) {
    if (!createAction) return null;
    const editorCreators = {
        'create-plexiscribe': window.createPlexiscribe,
        'create-plexiscript': window.createPlexiscript,
        'create-plexiboard': window.createWhiteboard,
    };
    if (createAction in editorCreators) {
        const creator = editorCreators[createAction];
        return typeof creator === 'function' ? creator : 'loading';
    }
    if (createAction === 'create-plexistash-item') return () => void createDomainItem('plexistash');
    if (createAction === 'create-plexisum-workbook') return () => void createDomainItem('plexisum');
    if (
        window.SuiteAppCreators
        && typeof window.SuiteAppCreators[createAction] === 'function'
    ) {
        return window.SuiteAppCreators[createAction];
    }
    return null;
}

export function init() {
    if (state.initialized || typeof document === 'undefined') return;
    const ui = elements();
    if (!ui.shell || !ui.launcherButton) return;
    state.initialized = false;

    ui.launcherButton.addEventListener('click', () => {
        // On the chat page the mark opens the standalone suite shell. On the
        // standalone page the shell chrome owns this button as the app-picker
        // trigger; navigating home here would both fight the picker and push
        // an extra #suite=home entry onto browser history.
        if (isStandaloneSuitePage()) return;
        window.location.href = '/suite';
    });
    // Note: the duplicate "Open Plexichat" header button (#plexisuite-back-chat)
    // was removed from app.html — chat opens via its app card / rail item.
    ui.switcherButton?.addEventListener('click', () => {
        if (ui.switcher?.classList.contains('hidden')) renderSwitcher();
        else closeSwitcher();
    });
    ui.switcher?.addEventListener('keydown', handleSwitcherKeydown);
    ui.search?.addEventListener('input', handleSearch);
    ui.createButton?.addEventListener('click', () => {
        if (state.activeAppId) {
            const app = getSuiteAppManifest(state.activeAppId);
            const createAction = app?.createAction;
            const creator = resolveSuiteCreator(createAction);
            if (typeof creator === 'function') {
                creator();
            } else if (creator === 'loading') {
                window.showToast(`${app?.label || 'This app'} editor is still loading. Please try again.`, 'warning');
            } else {
                window.showToast(`${app?.label || 'This app'} creation is not wired yet.`, 'info');
            }
        } else {
            window.showToast('Choose an app to create something new.', 'info');
        }
    });
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);

    // All entry-main modules finish evaluating before DOMContentLoaded, so
    // window.ArtifactPanel is guaranteed to be available by init time.
    if (
        typeof window.ArtifactPanel !== 'undefined'
        && typeof window.ArtifactPanel.on === 'function'
    ) {
        window.ArtifactPanel.on('close', resetEmbeddedArtifactHash);
    }

    let route = parseSuiteHash();
    if (!route && !window.location.hash) {
        route = parseSuiteHash(initialSuiteHash);
    }
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    window.PLEXISUITE_INITIAL_HASH = '';
    if (route) {
        void openSuiteHome(
            route.appId,
            route.objectId ? { id: route.objectId } : null,
            false,
        );
    } else if (window.location.hash) {
        window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

