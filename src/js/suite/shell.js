/**
 * Standalone PlexiSuite shell chrome (suite.html).
 *
 * Owns the full-browser application frame: the compact left app rail, the top
 * bar (current app name, global search, account), the persistent ribbon, and
 * route-aware active-state highlighting. All suite app rendering itself stays
 * in the launcher (launcher.js) — this module only wires the chrome around it
 * and forwards ribbon/top-bar intents onto the launcher's own controls.
 */

import { parseSuiteHash } from './shared/navigation.js';
import { registerSuiteAction } from './shared/actions.js';
import { getRecentApps, recordRecentApp } from './shared/recents.js';
import { createRovingFocus, isNavigable } from './shared/roving-tabindex.js';
import { announceSuiteStatus, ensureLiveRegion } from './shared/status.js';
import { wireSearchAnnouncements } from './shared/search-a11y.js';
import { createPickerNavigation } from './shared/picker-navigation.js';
import { createOverlayLayer } from './shared/overlay-stack.js';
import {
    createRailToggle,
    RAIL_COLLAPSE_QUERY,
} from './shared/responsive-rail.js';
import { createAggregatedStatusRegion } from './shared/status-aggregate.js';
import { setStageLoading } from './shared/picker-skeleton.js';
import {
    ensureAccessibleName,
    nameInteractiveElements,
    setCompositeWidget,
    setDisclosure,
} from './shared/a11y.js';
import {
    applyContextEdit,
    formatContextEdit,
    formatContextRestore,
    hasRestoreContext,
    parseContextEdit,
} from './shared/context-restore.js';
import { createCommandPalette, isPaletteShortcut } from './shared/command-palette.js';
import {
    createShortcutOverlay,
    isHelpShortcut,
    isTypingTarget,
} from './shared/shortcuts.js';
import {
    getSuiteAppManifest,
    PLEXISUITE_APP_MANIFESTS,
} from './registry/app-manifests.js';
import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../ui/history-dismiss.js';

// Every shell-originated status change goes through one live region.
let lastAnnouncedAppId = undefined;
// Composite controllers for the suite chrome. Kept so route/state changes can
// retarget a widget's single Tab stop without stealing focus.
let railRoving = null;
const ribbonRovings = [];
// Controller for the Account ribbon row, which owns the settings menu
// trigger. The settings menu reuses it so arrow keys keep wrapping and the
// row keeps a single Tab stop while the menu is open.
let settingsRowRoving = null;
function suiteStatus(message, options) {
    return announceSuiteStatus(message, options);
}

function railItems() {
    return [...document.querySelectorAll('.suite-rail-item[data-suite-app]')];
}

function suiteTopbarTitleFor(appId) {
    if (!appId) return 'Home';
    return getSuiteAppManifest(appId)?.label
        || (appId.charAt(0).toUpperCase() + appId.slice(1));
}

function iconNameFor(app) {
    const value = String(app?.icon || 'squares-four').replace(/^ph-/, '');
    return /^[a-z0-9-]+$/.test(value) ? value : 'squares-four';
}

function syncRailActiveState() {
    const route = parseSuiteHash();
    const activeAppId = route?.appId || null;
    const app = activeAppId ? getSuiteAppManifest(activeAppId) : null;
    for (const item of railItems()) {
        const isActive = (item.dataset.suiteApp || null) === activeAppId;
        item.classList.toggle('active', isActive);
        if (isActive) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    }
    // The rail group is built before the first route sync. Keep its single Tab
    // stop on the item that now carries aria-current, without moving focus.
    if (railRoving) {
        const activeIndex = railRoving.getItems()
            .findIndex((item) => item.classList.contains('active'));
        if (activeIndex >= 0) railRoving.setActive(activeIndex);
    }
    // New/Browse are enabled and disabled with the active app. Revalidate each
    // ribbon row so a disabled command cannot retain the row's Tab stop.
    for (const roving of ribbonRovings) roving.refresh();
    const label = suiteTopbarTitleFor(activeAppId);
    const title = document.getElementById('suite-topbar-title');
    if (title) title.textContent = label;
    const ribbonApp = document.getElementById('suite-ribbon-app');
    if (ribbonApp) ribbonApp.textContent = label;
    const ribbonIcon = document.getElementById('suite-ribbon-app-icon');
    if (ribbonIcon) ribbonIcon.className = `ph ph-${iconNameFor(app)}`;
    document.title = activeAppId ? `${label} · PlexiSuite` : 'PlexiSuite';

    const newButton = document.querySelector('[data-suite-command="new"]');
    const browseButton = document.querySelector('[data-suite-command="browse"]');
    if (newButton) newButton.disabled = !activeAppId;
    if (browseButton) browseButton.disabled = !activeAppId;

    // Show exactly which chat context a switch back will restore.
    const contextChip = document.getElementById('suite-context-restore');
    if (contextChip) {
        const state = window.AppState || {};
        const names = {
            serverName: state.currentServer?.name,
            channelName: state.currentChannel?.name,
            conversationName: state.currentChannel?.recipient_name,
        };
        const context = hasRestoreContext(route) ? route : null;
        contextChip.textContent = context
            ? formatContextRestore(context, names)
            : 'Switching back restores your last chat';
        contextChip.classList.toggle('hidden', !context);
    }

    if (activeAppId !== lastAnnouncedAppId) {
        lastAnnouncedAppId = activeAppId;
        suiteStatus(activeAppId ? `${label} is open` : 'Suite home is open');
    }

    // The stage scrim is a transient navigation affordance with no other
    // completion signal. Leaving it mounted after the route sync covered the
    // suite (and its header controls) for the rest of the session.
    setStageLoading(document.getElementById('suite-stage'), false);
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

function openSuiteApp(appId) {
    recordRecentApp(appId);
    suiteStatus(`Opening ${getSuiteAppManifest(appId)?.label || appId}`);
    if (appId === 'plexichat') {
        window.location.href = '/app';
        return;
    }
    if (typeof window.openSuiteHome === 'function') {
        void window.openSuiteHome(appId);
    }
}

function wireAppPicker() {
    const button = document.getElementById('plexisuite-home-btn');
    const picker = document.getElementById('suite-app-picker');
    if (!button || !picker) return;

    // Single composite widget: one tab stop, arrow keys move inside it.
    const pickerNav = createPickerNavigation(picker);
    setCompositeWidget(picker, { role: 'dialog', labelledBy: 'suite-app-picker-title' });
    // One layer in the shared overlay stack: Escape belongs to the topmost
    // surface, so an open palette or cheatsheet above the picker keeps it open.
    const pickerLayer = createOverlayLayer('suite-app-picker');

    const close = (restoreFocus = false) => {
        pickerLayer.close();
        picker.classList.add('hidden');
        button.setAttribute('aria-expanded', 'false');
        // Drop the Back guard on every close path (Escape, toggle, outside
        // click, tile pick): its marker entry is popped without replaying
        // navigation. On a Back dismissal the guard has already cleared the
        // registry, so this is a no-op there. Tile picks navigate BEFORE
        // close() (see tile handlers) so the guard's sync() sees the new
        // route entry above the marker and leaves it alone instead of
        // popping back over it.
        unregisterHistoryDismiss('suite-app-picker');
        if (restoreFocus) button.focus();
    };

    const refreshRecentSection = () => {
        const existing = picker.querySelector('.suite-app-picker-recent');
        existing?.remove();
        const recentIds = getRecentApps();
        if (!recentIds.length) return;
        const recent = document.createElement('div');
        recent.className = 'suite-app-picker-recent';
        const heading = document.createElement('p');
        heading.className = 'suite-app-picker-section-label';
        heading.textContent = 'Recent items';
        recent.appendChild(heading);
        const row = document.createElement('div');
        row.className = 'suite-app-picker-recent-row';
        for (const id of recentIds) {
            const manifest = getSuiteAppManifest(id);
            if (!manifest) continue;
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'suite-app-picker-recent-item';
            tile.dataset.recentAppId = id;
            const glyph = document.createElement('i');
            glyph.className = manifest.icon || 'ph ph-squares-four';
            glyph.setAttribute('aria-hidden', 'true');
            const label = document.createElement('span');
            label.textContent = manifest.label;
            tile.append(glyph, label);
            tile.addEventListener('click', () => {
                // Plexichat leaves the suite document for a real page load.
                // close() pops the picker's history marker with history.back(),
                // and starting the load in the same task let that pop cancel
                // it, stranding the page on its old suite route. Close first
                // and load once the pop has been processed, so the marker
                // leaves no extra entry behind.
                if (id === 'plexichat') {
                    close();
                    setTimeout(() => openSuiteApp(id), 0);
                    return;
                }
                // Navigate first: openSuiteHome pushes the new route entry
                // synchronously, so close()'s guard unregister sees a
                // non-marker current entry and does not pop over the pick.
                openSuiteApp(id);
                close();
            });
            row.appendChild(tile);
        }
        if (row.childElementCount) {
            recent.appendChild(row);
            const grid = picker.querySelector('.suite-app-picker-grid');
            grid?.before(recent);
        }
    };

    const build = () => {
        if (picker.dataset.ready === 'true') {
            refreshRecentSection();
            return;
        }
        picker.innerHTML = '';
        const head = document.createElement('div');
        head.className = 'suite-app-picker-head';
        const copy = document.createElement('div');
        const title = document.createElement('strong');
        // The dialog's visible title must also be a real heading so screen
        // reader heading navigation can reach it; aria-labelledby names the
        // dialog from this same element.
        title.id = 'suite-app-picker-title';
        title.setAttribute('role', 'heading');
        title.setAttribute('aria-level', '2');
        title.textContent = 'PlexiSuite';
        const detail = document.createElement('span');
        detail.textContent = 'One workspace for chat, files, and focused apps.';
        copy.append(title, detail);
        head.appendChild(copy);
        picker.appendChild(head);

        const grid = document.createElement('div');
        grid.className = 'suite-app-picker-grid';
        for (const manifest of PLEXISUITE_APP_MANIFESTS) {
            const tile = document.createElement('button');
            tile.type = 'button';
            tile.className = 'suite-app-picker-app';
            tile.dataset.appId = manifest.id;
            const icon = document.createElement('span');
            icon.className = 'suite-app-picker-icon';
            const glyph = document.createElement('i');
            glyph.className = manifest.icon || 'ph ph-squares-four';
            glyph.setAttribute('aria-hidden', 'true');
            icon.appendChild(glyph);
            const text = document.createElement('span');
            text.className = 'suite-app-picker-copy';
            const label = document.createElement('strong');
            label.textContent = manifest.label;
            const full = document.createElement('span');
            full.textContent = manifest.fullLabel || manifest.label;
            text.append(label, full);
            tile.append(icon, text);
            tile.addEventListener('click', () => {
                // Same full-load case as refreshRecentSection: the marker
                // pop must settle before the load starts, or history.back()
                // cancels it.
                if (manifest.id === 'plexichat') {
                    close();
                    setTimeout(() => openSuiteApp(manifest.id), 0);
                    return;
                }
                // Navigate first, as in refreshRecentSection: the pushed
                // route entry shields the pick from the marker cleanup pop.
                openSuiteApp(manifest.id);
                close();
            });
            grid.appendChild(tile);
        }
        picker.appendChild(grid);
        refreshRecentSection();

        const footer = document.createElement('div');
        footer.className = 'suite-app-picker-footer';
        const home = document.createElement('button');
        home.type = 'button';
        home.textContent = 'Suite home';
        home.addEventListener('click', () => {
            // Navigate first (synchronous pushState in openSuiteHome), then
            // close, so the Back-guard cleanup cannot pop over the home route.
            if (typeof window.openSuiteHome === 'function') void window.openSuiteHome();
            close();
        });
        const settings = document.createElement('a');
        settings.href = '/settings';
        settings.textContent = 'Settings';
        const chat = document.createElement('a');
        chat.href = '/app';
        chat.textContent = 'Back to Chat';
        footer.append(home, settings, chat);
        picker.appendChild(footer);
        // Icon-only tiles still get a name when responsive CSS hides text.
        nameInteractiveElements(picker);
        picker.dataset.ready = 'true';
    };

    button.addEventListener('click', (event) => {
        event.stopPropagation();
        build();
        pickerNav.refresh();
        if (picker.classList.contains('hidden')) {
            pickerLayer.open();
            picker.classList.remove('hidden');
            button.setAttribute('aria-expanded', 'true');
            // Arm the Back guard on reveal: Back closes the picker (restoring
            // focus like Escape, via close(true)) instead of replaying the
            // suite hash route underneath it. close() unregisters.
            registerHistoryDismiss('suite-app-picker', () => close(true));
            pickerNav.focusFirst();
        } else {
            close();
        }
    });
    document.addEventListener('click', (event) => {
        if (picker.classList.contains('hidden')) return;
        if (!picker.contains(event.target) && !button.contains(event.target)) close();
    });
    document.addEventListener('keydown', (event) => {
        // Topmost-only: a palette or cheatsheet opened above the picker owns
        // Escape (and marks the event handled), so this listener stays put.
        if (!pickerLayer.claimEscape(event)) return;
        close(true);
    });
    picker.addEventListener('keydown', (event) => pickerNav.handleKeydown(event));
}

function wireRail() {
    for (const item of railItems()) {
        ensureAccessibleName(item, item.title || '');
        item.addEventListener('click', () => {
            const appId = item.dataset.suiteApp;
            recordRecentApp(appId);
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

// The rail and each ribbon group are composite widgets: one tab stop each,
// arrow keys move inside them. Buttons keep their native Enter/Space activation.
function wireRovingFocus() {
    const rail = document.querySelector('.suite-rail');
    railRoving = null;
    if (rail) {
        const items = [...rail.querySelectorAll('button, a')];
        const activeIndex = items.findIndex((item) => item.classList.contains('active'));
        railRoving = createRovingFocus(items, { orientation: 'vertical' });
        if (activeIndex >= 0) railRoving.focusAt(activeIndex);
        rail.addEventListener('keydown', (event) => railRoving.handleKeydown(event));
    }
    ribbonRovings.length = 0;
    settingsRowRoving = null;
    for (const row of document.querySelectorAll('.suite-ribbon-row')) {
        const items = [...row.querySelectorAll('button, a')];
        if (!items.length) continue;
        const roving = createRovingFocus(items, { orientation: 'horizontal' });
        ribbonRovings.push(roving);
        if (row.contains(document.getElementById('suite-settings-menu'))) {
            settingsRowRoving = roving;
        }
        row.addEventListener('keydown', (event) => roving.handleKeydown(event));
    }
}

// Count what the launcher is currently showing so the live region can
// report a real number instead of a vague "search complete".
function visibleSearchResultCount() {
    const cards = [...document.querySelectorAll(
        '.plexisuite-app-card:not(.hidden), .plexisuite-recent-grid > :not(.hidden)',
    )];
    return cards.filter((card) => !card.classList.contains('skeleton')
        && !card.classList.contains('inline-loading')
        && !card.classList.contains('plexisuite-jump-empty')).length;
}

// The top bar mirrors its search intent onto the launcher's control so the
// existing search filtering keeps working unchanged.
function wireTopbarForwarding() {
    const globalSearch = document.getElementById('suite-global-search');
    const launcherSearch = document.getElementById('plexisuite-search');
    if (globalSearch && launcherSearch) {
        wireSearchAnnouncements({
            input: globalSearch,
            getCount: visibleSearchResultCount,
            announce: suiteStatus,
        });
        globalSearch.addEventListener('input', () => {
            if (launcherSearch.value !== globalSearch.value) {
                launcherSearch.value = globalSearch.value;
            }
            launcherSearch.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
}

function wireRibbon() {
    const commands = {
        new: () => document.getElementById('plexisuite-create-btn')?.click(),
        browse: () => {
            const route = parseSuiteHash();
            if (typeof window.openSuiteHome === 'function') {
                void window.openSuiteHome(route?.appId || null);
            }
        },
        search: () => document.getElementById('suite-global-search')?.focus(),
        home: () => {
            if (typeof window.openSuiteHome === 'function') void window.openSuiteHome();
        },
        shortcuts: () => shortcutOverlay?.open(),
    };
    for (const button of document.querySelectorAll('[data-suite-command]')) {
        const handler = commands[button.dataset.suiteCommand];
        if (!handler) continue;
        button.addEventListener('click', (event) => {
            event.preventDefault();
            handler();
        });
    }
}

// Commands are registered once through the shared registry; the palette,
// the help overlay and any future shortcut surface all read the same list.
function registerSuiteCommands() {
    registerSuiteAction({
        id: 'suite.home',
        label: 'Go to Suite home',
        group: 'Navigate',
        keywords: ['home', 'launcher', 'apps'],
        run: () => {
            if (typeof window.openSuiteHome === 'function') void window.openSuiteHome();
        },
    });
    for (const manifest of PLEXISUITE_APP_MANIFESTS) {
        registerSuiteAction({
            id: `suite.open.${manifest.id}`,
            label: `Open ${manifest.fullLabel || manifest.label}`,
            group: 'Apps',
            keywords: [manifest.id, manifest.label, manifest.fullLabel],
            icon: manifest.icon,
            run: () => openSuiteApp(manifest.id),
        });
    }
    registerSuiteAction({
        id: 'suite.search',
        label: 'Search PlexiSuite',
        group: 'Find',
        keywords: ['find', 'filter', 'lookup'],
        run: () => document.getElementById('suite-global-search')?.focus(),
    });
    registerSuiteAction({
        id: 'suite.settings',
        label: 'Open settings',
        group: 'Account',
        keywords: ['preferences', 'account'],
        run: () => { window.location.href = '/settings'; },
    });
    registerSuiteAction({
        id: 'suite.shortcuts',
        label: 'Show keyboard shortcuts',
        group: 'Help',
        hint: '?',
        keywords: ['help', 'keys', 'cheatsheet'],
        run: () => shortcutOverlay?.open(),
    });
    registerSuiteAction({
        id: 'suite.chat',
        label: 'Back to Plexichat',
        group: 'Navigate',
        keywords: ['chat', 'messages', 'exit'],
        run: () => { window.location.href = '/app'; },
    });
}

let shortcutOverlay = null;

function wireShortcutsOverlay() {
    const root = document.getElementById('suite-shortcuts-overlay');
    shortcutOverlay = createShortcutOverlay({ root });
    document.addEventListener('keydown', (event) => {
        if (!isHelpShortcut(event) || isTypingTarget(event.target)) return;
        event.preventDefault();
        shortcutOverlay.toggle();
    });
}

function wireCommandPalette() {
    const root = document.getElementById('suite-command-palette');
    const palette = createCommandPalette({
        root,
        onRun: (command) => {
            suiteStatus(`Running ${command.label}`);
            command.run();
        },
        onShowShortcuts: () => shortcutOverlay?.open(),
    });
    document.addEventListener('keydown', (event) => {
        if (!isPaletteShortcut(event)) return;
        event.preventDefault();
        palette.toggle();
    });
}

// Only menuitems that are actually visible are keyboard-reachable. The shared
// navigability filter excludes links under the menu's hidden ancestor.
function settingsMenuItems() {
    const menu = document.getElementById('suite-settings-menu');
    if (!menu) return [];
    return [...menu.querySelectorAll('[role="menuitem"]')].filter(isNavigable);
}

function wireSettingsMenu() {
    const button = document.getElementById('suite-settings-btn');
    const menu = document.getElementById('suite-settings-menu');
    if (!button || !menu) return;

    setDisclosure(button, menu, false, { role: 'menu' });
    // Escape belongs to the topmost suite surface; the menu only closes when
    // no palette or cheatsheet is stacked above it.
    const menuLayer = createOverlayLayer('suite-settings-menu');
    const close = (restoreFocus = false) => {
        menuLayer.close();
        const focusInside = menu.contains(document.activeElement);
        // Drop the Back guard on every close path (Escape, toggle, outside
        // click, item pick): the marker cleanup pop replays no navigation.
        // On a Back dismissal the guard already cleared the registry.
        unregisterHistoryDismiss('suite-settings-menu');
        menu.classList.add('hidden');
        setDisclosure(button, menu, false, { role: 'menu' });
        if (settingsRowRoving) {
            const index = settingsRowRoving.getItems().indexOf(button);
            if (index >= 0) settingsRowRoving.setActive(index);
        }
        if (restoreFocus || focusInside) button.focus();
    };
    const open = () => {
        menuLayer.open();
        menu.classList.remove('hidden');
        setDisclosure(button, menu, true, { role: 'menu' });
        // Arm the Back guard on reveal: Back closes the menu (focus returns
        // to the trigger like Escape, via close(true)) instead of replaying
        // the suite hash route underneath it. close() unregisters.
        registerHistoryDismiss('suite-settings-menu', () => close(true));
        const first = settingsMenuItems()[0];
        if (!first) return;
        if (settingsRowRoving) {
            const index = settingsRowRoving.getItems().indexOf(first);
            if (index >= 0) {
                settingsRowRoving.focusAt(index);
                return;
            }
        }
        first.focus();
    };

    button.addEventListener('click', (event) => {
        event.stopPropagation();
        if (menu.classList.contains('hidden')) open();
        else close();
    });
    menu.addEventListener('click', (event) => {
        if (!event.target.closest('[data-suite-command], a')) return;
        close();
    });
    document.addEventListener('click', (event) => {
        if (!menu.classList.contains('hidden') && !menu.contains(event.target) && event.target !== button) {
            close();
        }
    });
    document.addEventListener('keydown', (event) => {
        if (!menuLayer.claimEscape(event)) return;
        close(true);
    });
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

// One aggregate for every app's save/sync/offline/error state. Apps
// report through `suitestatus` CustomEvents; connectivity comes from
// the window online/offline events. The visible chip mirrors the same
// priority-ordered result for sighted users.
function wireAggregatedStatus() {
    let chip = document.getElementById('suite-status-chip');
    const actions = document.querySelector('.suite-topbar-actions');
    if (!chip && actions) {
        chip = document.createElement('span');
        chip.id = 'suite-status-chip';
        chip.className = 'suite-status-chip hidden';
        chip.setAttribute('role', 'status');
        chip.setAttribute('aria-live', 'polite');
        actions.prepend(chip);
    }
    const region = createAggregatedStatusRegion({ chip });
    window.PlexiSuiteStatus = region;
    return region;
}

// Below the phone breakpoint the rail collapses by default; the toggle
// in the top bar lets users override it and remembers the choice.
function wireResponsiveRail() {
    const frame = document.querySelector('.suite-frame');
    const actions = document.querySelector('.suite-topbar-actions');
    if (!frame || !actions) return null;
    let toggle = document.getElementById('suite-rail-toggle');
    if (!toggle) {
        toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.id = 'suite-rail-toggle';
        toggle.className = 'suite-rail-toggle';
        toggle.innerHTML = '<i class="ph ph-list" aria-hidden="true"></i>';
        actions.prepend(toggle);
    }
    const media = typeof window.matchMedia === 'function'
        ? window.matchMedia(RAIL_COLLAPSE_QUERY)
        : null;
    let storage;
    try { storage = window.sessionStorage; } catch { storage = null; }
    const rail = createRailToggle({ frame, toggle, media, storage });
    window.PlexiSuiteRail = rail;
    return rail;
}

// Turn the context hint into an editable disclosure. Applying an edit
// rewrites the server/channel query params in place so switching back
// restores the context the user actually chose.
function wireContextRestoreEditor() {
    const chip = document.getElementById('suite-context-restore');
    if (!chip) return;
    chip.setAttribute('tabindex', '0');
    chip.setAttribute('role', 'button');
    chip.setAttribute('aria-label', 'Edit chat context to restore');
    chip.classList.add('suite-context-restore-editable');

    const closeEditor = () => {
        chip.parentElement?.querySelector('.suite-context-editor')?.remove();
        chip.classList.remove('hidden');
        chip.focus();
    };
    const openEditor = () => {
        if (chip.parentElement?.querySelector('.suite-context-editor')) return;
        const route = parseSuiteHash() || {};
        const form = document.createElement('form');
        form.className = 'suite-context-editor';
        form.setAttribute('aria-label', 'Edit chat restore context');
        const label = document.createElement('label');
        label.className = 'suite-context-editor-label';
        label.textContent = 'Server and channel to restore';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'suite-context-editor-input';
        input.value = formatContextEdit(route);
        input.placeholder = 'server/channel';
        input.setAttribute('aria-label', 'Server and channel to restore');
        const apply = document.createElement('button');
        apply.type = 'submit';
        apply.className = 'suite-context-editor-apply';
        apply.textContent = 'Apply';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'suite-context-editor-cancel';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', closeEditor);
        form.append(label, input, apply, cancel);
        form.addEventListener('submit', (event) => {
            event.preventDefault();
            const edit = parseContextEdit(input.value);
            const next = applyContextEdit(route, edit);
            const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
            for (const key of ['server', 'channel', 'conversation']) params.delete(key);
            if (next.serverId) params.set('server', next.serverId);
            if (next.channelId) params.set('channel', next.channelId);
            history.replaceState(null, '', `#${params.toString()}`);
            // Show the scrim before the navigation it covers: the route sync
            // below is what clears it again.
            setStageLoading(document.getElementById('suite-stage'), true, { label: 'Restoring chat context' });
            window.dispatchEvent(new Event('suitenavigate'));
            suiteStatus(`Chat context set to ${formatContextEdit(next) || 'your last chat'}`);
            form.remove();
            chip.classList.remove('hidden');
            chip.focus();
        });
        chip.after(form);
        chip.classList.add('hidden');
        input.focus();
    };
    chip.addEventListener('click', openEditor);
    chip.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        openEditor();
    });
}

async function boot() {
    ensureLiveRegion();
    wireAggregatedStatus();
    wireResponsiveRail();
    wireContextRestoreEditor();
    registerSuiteCommands();
    wireCommandPalette();
    wireShortcutsOverlay();
    wireAppPicker();
    wireRail();
    wireRovingFocus();
    wireTopbarForwarding();
    wireRibbon();
    wireSettingsMenu();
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
