/**
 * Standalone PlexiSuite shell chrome (suite.html).
 *
 * Owns the full-browser application frame: the left app rail, the top bar
 * (current app name, global search, create action, account), and route-aware
 * active-state highlighting. All suite app rendering itself stays in the
 * launcher (launcher.js) — this module only wires the chrome around it and
 * forwards top-bar intents onto the launcher's own controls.
 */

import { parseSuiteHash } from './shared/navigation.js';
import { getSuiteAppManifest } from './registry/app-manifests.js';

function railItems() {
    return [...document.querySelectorAll('.suite-rail-item[data-suite-app]')];
}

function suiteTopbarTitleFor(appId) {
    if (!appId) return 'Home';
    return getSuiteAppManifest(appId)?.label
        || (appId.charAt(0).toUpperCase() + appId.slice(1));
}

function syncRailActiveState() {
    const route = parseSuiteHash();
    const activeAppId = route?.appId || null;
    for (const item of railItems()) {
        const isActive = (item.dataset.suiteApp || null) === activeAppId;
        item.classList.toggle('active', isActive);
        if (isActive) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    }
    const title = document.getElementById('suite-topbar-title');
    if (title) title.textContent = suiteTopbarTitleFor(activeAppId);
}

// history.pushState does not fire hashchange/popstate, but the launcher uses
// it for every in-suite navigation. Notify the chrome without touching the
// launcher's internals.
function installNavigationObserver() {
    const originalPushState = window.history.pushState.bind(window.history);
    window.history.pushState = function patchedPushState(...args) {
        const result = originalPushState(...args);
        window.dispatchEvent(new Event('suitenavigate'));
        return result;
    };
    window.addEventListener('suitenavigate', syncRailActiveState);
    window.addEventListener('hashchange', syncRailActiveState);
    window.addEventListener('popstate', syncRailActiveState);
}

function wireRail() {
    for (const item of railItems()) {
        item.addEventListener('click', () => {
            const appId = item.dataset.suiteApp;
            if (appId === 'plexichat') {
                // Chat is a real app in the suite: navigate to the chat page,
                // which owns its own sidebars, members list, and artifact pane.
                window.location.href = '/app';
                return;
            }
            if (typeof window.openSuiteHome === 'function') {
                void window.openSuiteHome(appId);
            }
        });
    }
}

// The top bar mirrors its search/create intent onto the launcher's controls
// so all existing search filtering and create flows keep working unchanged.
function wireTopbarForwarding() {
    const globalSearch = document.getElementById('suite-global-search');
    const launcherSearch = document.getElementById('plexisuite-search');
    if (globalSearch && launcherSearch) {
        globalSearch.addEventListener('input', () => {
            if (launcherSearch.value !== globalSearch.value) {
                launcherSearch.value = globalSearch.value;
            }
            launcherSearch.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    const newButton = document.getElementById('suite-new-btn');
    const launcherCreate = document.getElementById('plexisuite-create-btn');
    if (newButton && launcherCreate) {
        newButton.addEventListener('click', () => launcherCreate.click());
    }
}

async function loadAccountAvatar() {
    const avatar = document.getElementById('suite-user-avatar');
    const wrapper = document.getElementById('suite-user');
    if (!avatar) return;
    try {
        const result = await window.PlexiAPI?.getMe?.(true);
        if (!result || result.error) return;
        const user = result.user || result.data || result;
        const name = user?.display_name || user?.username || user?.name || '';
        const avatarUrl = user?.avatar_url || user?.avatar;
        if (avatarUrl) {
            avatar.style.backgroundImage = `url("${String(avatarUrl).replace(/"/g, '%22')}")`;
            avatar.textContent = '';
        } else if (name) {
            avatar.textContent = name.trim().charAt(0).toUpperCase();
        }
        if (wrapper && name) {
            wrapper.title = name;
        }
    } catch {
        // The avatar is decorative; never break the shell over it.
    }
}

async function ensureAuthenticated() {
    if (!window.PLEXICHAT_API_READY) {
        const cfg = window.PLEXICHAT_CONFIG || {};
        let savedServerUrl = '';
        try {
            savedServerUrl = localStorage.getItem('plexichat_server_url') || '';
        } catch {
            // Storage may be blocked; cookie auth still works below.
        }
        const savedApiUrl = (cfg.serverUrl || '').trim()
            || savedServerUrl
            || window.PLEXICHAT_DEFAULT_SERVER
            || window.location.origin;
        window.PLEXICHAT_API_READY = window.PlexiAPI.init(savedApiUrl, null);
    }
    await window.PLEXICHAT_API_READY;
    const authed = await window.PlexiAPI.isAuthenticated();
    if (!authed) {
        window.location.href = '/';
        return false;
    }
    return true;
}

// The artifact editor adapters expose window.createPlexiscribe /
// window.createPlexiscript / window.createWhiteboard, which the launcher's
// create flows and artifact workspaces depend on. Same init contract as the
// chat bootstrap (app.js).
function initEditorAdapters() {
    if (typeof window.PlexiscribeManager?.init === 'function') {
        window.PlexiscribeManager.init();
    }
    if (typeof window.PlexiscriptManager?.init === 'function') {
        window.PlexiscriptManager.init();
    }
    if (typeof window.WhiteboardManager?.init === 'function') {
        window.WhiteboardManager.init();
    }
}

async function boot() {
    wireRail();
    wireTopbarForwarding();
    installNavigationObserver();
    syncRailActiveState();

    if (!(await ensureAuthenticated())) return;

    initEditorAdapters();
    void loadAccountAvatar();

    // The launcher opens deep-linked routes (#app=… / #suite=…) on its own
    // during module evaluation. With no route, render the Suite home.
    const hasRoute = Boolean(parseSuiteHash()) || Boolean(window.location.hash);
    if (!hasRoute && typeof window.openSuiteHome === 'function') {
        void window.openSuiteHome();
    }
}

if (typeof document !== 'undefined') {
    void boot();
}
