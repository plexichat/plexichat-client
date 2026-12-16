import { isAppOpenable } from './ui.js';
import { syncEvaluationNotice } from './ui.js';
import { appAvailabilityLabel } from './ui.js';
import { createIcon } from './ui.js';
import { safeIconName } from './ui.js';
import { setStatus } from './ui.js';
import { elements } from './ui.js';
import { renderBulkActionBar, runBulkAction } from './bulk-actions.js';
import { makeMenuKeyboardOperable } from './keyboard-menu.js';
import {
    registerHistoryDismiss,
    unregisterHistoryDismiss,
} from '../../ui/history-dismiss.js';
import { formatSuiteCardDate } from './card-date.js';
// Suite home and feed rendering: the app grid, jump-back-in, recents, the
// activity feeds, and the per-card Stash action menu.

// A single home surface never mounts more than this many item cards. A large
// or hostile API response must not be able to freeze the tab by forcing tens of
// thousands of DOM nodes on one render. Matches the artifact-list bound.
export const MAX_HOME_ITEMS = 60;

import { ctx } from './context.js';

import {
} from '../../api/suite.js';
import {
} from '../../api/artifacts.js';
import {
    createStashDownloadTicket,
    deleteStashItem,
    grantStashItem,
    pinStashItem,
    redeemStashDownloadTicket,
    updateStashItem,
} from '../../api/stash.js';
import {
} from '../../api/sum.js';
import {
} from '../apps/plexisum/workspace.js';
import {
} from '../apps/plexistash/workspace.js';
import {
} from '../apps/plexistash/upload.js';
import {
    downloadStashItem,
    openStashViewer,
} from '../apps/plexistash/viewer.js';
import {
} from '../shared/artifact-workspace.js';
import {
    createThumbnailResolver,
} from '../apps/plexistash/stash-home.js';
import {
} from '../apps/plexisum/local-viewer.js';
import {
} from '../apps/artifact-apps.js';
import {
    PLEXISUITE_APP_MANIFESTS,
    getSuiteAppManifest,
} from '../registry/app-manifests.js';
import { createAppIndex } from './recent-app-index.js';
import {
} from '../shared/navigation.js';
import {
} from '../launcher/catalog.js';
import {
    state,
} from '../launcher/state.js';
import {
} from '../launcher/filters.js';
import {
} from '../launcher/ui.js';
import {
} from '../shared/search.js';
// activity feeds, and the per-card Stash action menu.

export function updateBreadcrumb(items = []) {
    const { breadcrumb } = elements();
    if (!breadcrumb) return;
    const list = breadcrumb.querySelector('.plexisuite-breadcrumb-list');
    if (!list) return;
    list.innerHTML = '';
    // Always start with Suite home
    const homeItem = document.createElement('li');
    homeItem.className = 'plexisuite-breadcrumb-item';
    const homeLink = document.createElement('a');
    homeLink.href = '#home';
    homeLink.className = 'plexisuite-breadcrumb-link';
    homeLink.textContent = 'Suite';
    homeLink.addEventListener('click', (e) => {
        e.preventDefault();
        ctx.openSuiteHome();
    });
    homeItem.appendChild(homeLink);
    list.appendChild(homeItem);
    // Add additional items
    for (const item of items) {
        const li = document.createElement('li');
        li.className = 'plexisuite-breadcrumb-item';
        if (item.action) {
            const link = document.createElement('a');
            link.href = '#';
            link.className = 'plexisuite-breadcrumb-link';
            link.textContent = item.label;
            link.addEventListener('click', (e) => {
                e.preventDefault();
                item.action();
            });
            li.appendChild(link);
        } else {
            const span = document.createElement('span');
            span.className = 'plexisuite-breadcrumb-link is-current';
            span.setAttribute('aria-current', 'page');
            span.textContent = item.label;
            li.appendChild(span);
        }
        list.appendChild(li);
    }
    breadcrumb.style.display = items.length > 0 ? '' : 'none';
}

export function renderApps() {
    const { appGrid } = elements();
    if (!appGrid) return;
    appGrid.innerHTML = '';

    for (const app of state.apps) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `plexisuite-app-card suite-app-${safeIconName(app.color || 'default')}`;
        card.dataset.appId = app.id;
        card.setAttribute('aria-label', `Open ${app.label}`);
        if (app.availability === 'contract_only') {
            card.classList.add('is-contract-only');
        }
        if (!isAppOpenable(app)) {
            card.classList.add('is-unavailable');
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
            card.setAttribute('aria-label', `${app.label} is unavailable`);
        }

        const icon = document.createElement('span');
        icon.className = 'plexisuite-app-icon';
        icon.appendChild(createIcon(app.icon));
        card.appendChild(icon);

        const copy = document.createElement('span');
        copy.className = 'plexisuite-app-copy';
        const label = document.createElement('strong');
        label.textContent = app.label;
        const description = document.createElement('span');
        description.textContent = app.id === 'plexichat'
            ? 'Messages, channels, and collaboration'
            : appAvailabilityLabel(app);
        copy.append(label, description);
        card.appendChild(copy);

        const arrow = createIcon('arrow-up-right');
        arrow.className = 'ph ph-arrow-up-right plexisuite-app-arrow';
        card.appendChild(arrow);
        if (isAppOpenable(app)) {
            card.addEventListener('click', () => ctx.openAppHome(app.id));
        }
        appGrid.appendChild(card);
    }
    // One evaluation-mode notice for the whole surface instead of one label
    // per app card.
    syncEvaluationNotice();
}

export function renderRecent(items = state.recent) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    // Search results / recents are rendered a card at a time. Index the app and
    // manifest catalogs once per render instead of running three linear scans
    // for every card (see recent-app-index.js).
    const appIndex = createAppIndex(state.apps, PLEXISUITE_APP_MANIFESTS);
    recentGrid.classList.remove('plexisuite-workspace-grid', 'plexisuite-domain-grid');
    recentGrid.innerHTML = '';
    const visible = Array.isArray(items) ? items.slice(0, MAX_HOME_ITEMS) : [];

    if (!visible.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-empty-state';
        empty.appendChild(createIcon('sparkle'));
        const heading = document.createElement('strong');
        heading.textContent = 'Your workspace is ready';
        const detail = document.createElement('span');
        detail.textContent = 'Create or open something to see it here.';
        empty.append(heading, detail);
        recentGrid.appendChild(empty);
        return;
    }

    for (const item of visible) {
        const manifest = appIndex.manifestFor(item);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-recent-card';
        card.dataset.itemId = item.id || '';
        const recentApp = appIndex.appFor(manifest);
        if (!isAppOpenable(recentApp)) {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
            card.setAttribute('aria-label', `${item.title || 'This item'} is unavailable`);
        } else {
            card.addEventListener('click', () => ctx.openAppHome(manifest.id, item));
        }

        const icon = document.createElement('span');
        icon.className = 'plexisuite-recent-icon';
        icon.appendChild(createIcon(manifest?.icon || 'file'));
        card.appendChild(icon);

        const copy = document.createElement('span');
        copy.className = 'plexisuite-recent-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled item';
        const summary = document.createElement('span');
        summary.textContent = item.summary || manifest?.label || 'PlexiSuite item';
        copy.append(title, summary);
        card.appendChild(copy);

        const status = document.createElement('span');
        status.className = 'plexisuite-recent-status';
        status.textContent = item.updatedAt ? formatSuiteCardDate(item.updatedAt) : '';
        card.appendChild(status);
        recentGrid.appendChild(card);
    }
}

export function renderFeedItems(items, grid, status, emptyTitle, emptyDetail, icon = 'sparkle') {
    if (!grid) return;
    const appIndex = createAppIndex(state.apps, PLEXISUITE_APP_MANIFESTS);
    grid.innerHTML = '';
    const visible = Array.isArray(items) ? items.slice(0, MAX_HOME_ITEMS) : [];
    if (!visible.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-empty-state';
        empty.appendChild(createIcon(icon));
        const heading = document.createElement('strong');
        heading.textContent = emptyTitle;
        const detail = document.createElement('span');
        detail.textContent = emptyDetail;
        empty.append(heading, detail);
        grid.appendChild(empty);
        setStatus(status, 'Nothing yet');
        // Both suite.html and app.html ship this grid hardcoded to aria-busy="true";
        // rendering has now completed, so the region is no longer busy.
        grid.setAttribute('aria-busy', 'false');
        return;
    }

    for (const item of visible) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-feed-card';
        card.dataset.itemId = item.id || '';
        const manifest = getSuiteAppManifest(item.appId);
        card.appendChild(createIcon(manifest?.icon || (item.artifactType === 'activity' ? 'pulse' : 'file')));
        const copy = document.createElement('span');
        copy.className = 'plexisuite-feed-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled item';
        const detail = document.createElement('span');
        detail.textContent = item.summary || manifest?.label || item.artifactType || 'PlexiSuite';
        copy.append(title, detail);
        card.appendChild(copy);
        const timestamp = document.createElement('time');
        timestamp.className = 'plexisuite-feed-time';
        const value = Number(item.updatedAt || item.createdAt);
        if (Number.isFinite(value) && value > 0) {
            timestamp.dateTime = new Date(value).toISOString();
            timestamp.textContent = formatSuiteCardDate(value);
        }
        card.appendChild(timestamp);
        if (manifest && isAppOpenable(appIndex.appFor(manifest))) {
            card.addEventListener('click', () => ctx.openAppHome(manifest.id, item));
        } else {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
        }
        grid.appendChild(card);
    }
    setStatus(status, `${visible.length} item${visible.length === 1 ? '' : 's'}`);
    // Every render path (including callers that skip loadSuiteData, e.g. a
    // router navigation rendering cached feeds) must retire the initial
    // aria-busy="true" so assistive tech does not treat the feed as loading.
    grid.setAttribute('aria-busy', 'false');
}

export function setUniversalHomeVisible(visible) {
    const ui = elements();
    ui.appGrid?.closest('.plexisuite-section')?.classList.toggle('hidden', !visible);
    ui.jumpSection?.classList.toggle('hidden', !visible);
    // On the universal home, "Jump back in" replaces the generic recent
    // section; app homes still use the recent section for their own work.
    ui.recentSection?.classList.toggle('hidden', visible);
    document.getElementById('plexisuite-home-feeds')?.classList.toggle('hidden', !visible);
}

export function renderJumpBackIn() {
    const ui = elements();
    const grid = ui.jumpGrid;
    if (!grid) return;
    grid.innerHTML = '';
    const items = Array.isArray(state.recent) ? state.recent.slice(0, 8) : [];
    setStatus(ui.jumpStatus, items.length ? `${items.length} recent` : 'Nothing yet');
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-jump-empty';
        empty.appendChild(createIcon('sparkle'));
        const copy = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = 'Your next idea starts here';
        const detail = document.createElement('span');
        detail.textContent = 'Open an app below or create something new.';
        copy.append(title, detail);
        empty.appendChild(copy);
        grid.appendChild(empty);
        return;
    }
    const appIndex = createAppIndex(state.apps, PLEXISUITE_APP_MANIFESTS);
    for (const item of items) {
        const manifest = appIndex.manifestFor(item);
        if (!manifest) continue;
        const app = appIndex.appFor(manifest);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `plexisuite-jump-card suite-app-${manifest.color || manifest.id}`;
        card.dataset.itemId = item.id || '';
        if (!isAppOpenable(app)) {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
        } else {
            card.addEventListener('click', () => ctx.openAppHome(manifest.id, item));
        }
        const icon = document.createElement('span');
        icon.className = 'plexisuite-jump-icon';
        icon.appendChild(createIcon(manifest.icon || 'file'));
        const copy = document.createElement('span');
        copy.className = 'plexisuite-jump-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled';
        const detail = document.createElement('span');
        detail.textContent = item.summary || manifest.fullLabel || manifest.label;
        copy.append(title, detail);
        const meta = document.createElement('span');
        meta.className = 'plexisuite-jump-meta';
        meta.textContent = manifest.label;
        const stamp = document.createElement('time');
        const value = Number(item.updatedAt || item.createdAt);
        if (Number.isFinite(value) && value > 0) {
            stamp.dateTime = new Date(value).toISOString();
            stamp.textContent = formatSuiteCardDate(value);
        }
        meta.appendChild(stamp);
        card.append(icon, copy, meta);
        grid.appendChild(card);
    }
}

export function renderUniversalFeeds() {
    const ui = elements();
    renderFeedItems(
        state.feeds.pinned,
        ui.pinnedGrid,
        ui.pinnedStatus,
        'Nothing pinned yet',
        'Pin an item from its app home to keep it close.',
        'push-pin',
    );
    renderFeedItems(
        state.feeds.shared,
        ui.sharedGrid,
        ui.sharedStatus,
        'Nothing shared with you yet',
        'Shared files, documents, and workbooks will appear here.',
        'users-three',
    );
    renderFeedItems(
        state.feeds.activity,
        ui.activityGrid,
        ui.activityStatus,
        'No Suite activity yet',
        'Changes and sharing activity will appear here.',
        'pulse',
    );
}

export function renderFeedFailure(grid, status, message, retry) {
    ctx.renderError(grid, message, retry);
    setStatus(status, 'Unavailable', 'alert');
}

// Back dismissal for the per-card Stash menus. There is one menu element per
// card, but only one can be open at a time, so every card menu shares a
// single history-dismiss key: opening a card menu hides its siblings and
// registers that entry (re-registering the same key overwrites the previous
// card's callback under the one shared marker, with no second marker push),
// and every close path funnels through closeStashCardMenuEntry so the guard
// is dropped exactly once. A stale entry closing late never unregisters a
// newer card's guard: release is ownership-checked against the armed entry.
const STASH_CARD_MENU_HISTORY_KEY = 'plexistash-card-menu';
let openStashCardMenuEntry = null;

/** Sequence for unique card-menu ids when several cards coexist. */
let stashCardMenuSeq = 0;

function hideOtherStashCardMenus(openEntry) {
    document.querySelectorAll('.plexistash-card-menu').forEach((other) => {
        if (other !== openEntry.menu) other.hidden = true;
    });
    // Hiding a sibling menu must also retract its trigger's announced state.
    document.querySelectorAll('.plexistash-card-more[aria-expanded="true"]').forEach((button) => {
        if (button !== openEntry.trigger) button.setAttribute('aria-expanded', 'false');
    });
}

function closeStashCardMenuEntry(entry, { restoreFocus = false, releaseGuard = true } = {}) {
    if (!entry) return;
    const ownsGuard = openStashCardMenuEntry === entry;
    // A menuitem pick holds the guard while its async action runs (see the
    // pick handler in createStashCardMenu): an ordinary close arriving
    // during the pick -- the keyboard helper's post-activation close fires
    // right after the click dispatch returns -- must hide the menu without
    // releasing the guard early, or the marker cleanup pop could land on
    // top of the navigation the action is about to push.
    const effectiveRelease = releaseGuard && !entry.picking;
    if (ownsGuard && effectiveRelease) {
        openStashCardMenuEntry = null;
        // On a Back dismissal the guard already cleared the registry, so
        // unregistering here is a no-op.
        unregisterHistoryDismiss(STASH_CARD_MENU_HISTORY_KEY);
    }
    entry.menu.hidden = true;
    entry.trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus && entry.trigger.isConnected !== false && typeof entry.trigger.focus === 'function') {
        entry.trigger.focus();
    }
}

function armStashCardMenuEntry(entry) {
    hideOtherStashCardMenus(entry);
    openStashCardMenuEntry = entry;
    // Arm the Back guard on reveal: Back closes the menu (focus returns to
    // its trigger like Escape) instead of replaying the suite route
    // underneath it. Every ordinary close path unregisters via
    // closeStashCardMenuEntry above.
    registerHistoryDismiss(STASH_CARD_MENU_HISTORY_KEY, () => {
        closeStashCardMenuEntry(entry, { restoreFocus: true });
    });
}

// Close any open per-card Stash action menu when the user clicks elsewhere.
if (typeof document !== 'undefined') {
    document.addEventListener('click', () => {
        document.querySelectorAll('.plexistash-card-menu').forEach((menu) => { menu.hidden = true; });
        document.querySelectorAll('.plexistash-card-more[aria-expanded="true"]').forEach((button) => {
            button.setAttribute('aria-expanded', 'false');
        });
        // The loops above hide every card menu directly, bypassing the
        // per-card funnel, so drop the Back guard here too -- unless a
        // menuitem pick is still running and holding it (its finally
        // releases it when the action settles).
        if (openStashCardMenuEntry && !openStashCardMenuEntry.picking) {
            openStashCardMenuEntry = null;
            unregisterHistoryDismiss(STASH_CARD_MENU_HISTORY_KEY);
        }
    });
}

// Permission-checked thumbnail URLs for image Stash items, cached by item id
// until their signed-URL expiry. Ticket/redeem are the real API bindings.
export const resolveStashThumbnail = createThumbnailResolver({
    createTicket: createStashDownloadTicket,
    redeemTicket: redeemStashDownloadTicket,
});

export function sortStashItems(items, sort) {
    const list = Array.isArray(items) ? [...items] : [];
    if (sort === 'name') {
        list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'size') {
        list.sort((a, b) => Number(b.metadata?.size || 0) - Number(a.metadata?.size || 0));
    } else {
        list.sort((a, b) => Number(b.updated_at || b.created_at || 0) - Number(a.updated_at || a.created_at || 0));
    }
    return list;
}

export function updateStashSelectionUi() {
    const root = document.querySelector('.plexistash-filemanager');
    if (!root) return;
    const bar = root.querySelector('[data-stash-selection-bar]');
    const text = root.querySelector('[data-stash-selection-text]');
    const count = state.stashSelection.size;
    if (bar) bar.hidden = count === 0;
    if (text) text.textContent = `${count} selected`;
    root.querySelectorAll('[data-stash-select]').forEach((checkbox) => {
        const isSelected = state.stashSelection.has(String(checkbox.dataset.itemId || ''));
        checkbox.checked = isSelected;
        const card = checkbox.closest('.plexistash-file-card');
        card?.classList.toggle('is-selected', isSelected);
        // Keep the option's announced selection state in sync with the visual
        // highlight and the checkbox: bulk select/clear and freshly rendered
        // cards otherwise leave a stale or missing aria-selected.
        card?.setAttribute('aria-selected', String(isSelected));
    });

    // Launcher-owned bulk bar: move / share / tag / export alongside the
    // file manager's existing pin / delete / download commands. Rebuilt on each
    // selection change so its count and enabled actions stay in sync.
    const host = root.querySelector('.plexistash-main') || root;
    host.querySelector('.plexisuite-bulk-bar')?.remove();
    host.appendChild(renderBulkActionBar({
        count,
        onAction: (action) => void runStashBulkAction(action),
        onClear: clearStashSelection,
    }));
}

export function clearStashSelection() {
    state.stashSelection.clear();
    updateStashSelectionUi();
}

export async function runStashBulkAction(action) {
    const selected = state.stash.items.filter((item) => state.stashSelection.has(String(item.id)));
    if (!selected.length) return;
    // Move / share / tag / export (and bulk download) are handled by the
    // launcher's injectable bulk dispatcher. Mutating actions refresh the list
    // so the new collection/tag/permission state is visible immediately.
    const result = await runBulkAction(action, {
        selected,
        deps: { updateStashItem, grantStashItem, downloadStashItem },
    });
    if (result.handled) {
        if (result.changed) {
            clearStashSelection();
            await ctx.loadDomainHome('plexistash');
        }
        return;
    }
    if (action === 'download') {
        for (const item of selected) await downloadStashItem(item);
        window.showToast?.(`${selected.length} download${selected.length === 1 ? '' : 's'} started`, 'success');
        return;
    }
    if (action === 'pin') {
        const results = await Promise.all(
            selected.filter((item) => !item.pinned).map((item) => pinStashItem(item.id, true)),
        );
        if (results.some((result) => result?.error)) {
            window.showToast?.('Some items could not be pinned', 'error');
        } else {
            window.showToast?.(`${selected.length} item${selected.length === 1 ? '' : 's'} pinned`, 'success');
        }
        clearStashSelection();
        await ctx.loadDomainHome('plexistash');
        return;
    }
    if (action === 'delete') {
        if (!window.confirm(`Delete ${selected.length} selected item${selected.length === 1 ? '' : 's'}?`)) return;
        const results = await Promise.all(selected.map((item) => deleteStashItem(item.id)));
        if (results.some((result) => result?.error)) {
            window.showToast?.('Some items could not be deleted', 'error');
        } else {
            window.showToast?.(`${selected.length} item${selected.length === 1 ? '' : 's'} deleted`, 'success');
        }
        state.stashSelection.clear();
        await ctx.loadDomainHome('plexistash');
    }
}

export function createStashCardMenu(item, appId) {
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-card-menu-wrap';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'icon-btn plexistash-card-more';
    trigger.setAttribute('aria-label', 'More actions');
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.appendChild(createIcon('dots-three'));

    const menu = document.createElement('div');
    menu.className = 'plexistash-card-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    // Name the whole menu panel on the trigger from construction: the
    // disclosure announces expanded state on every open/close path but
    // previously never said which menu it controls, and the menu carried
    // no id to name (the workspace-header Export toggle pattern).
    stashCardMenuSeq += 1;
    menu.id = `plexistash-card-menu-${stashCardMenuSeq}`;
    trigger.setAttribute('aria-controls', menu.id);

    // This card's identity for the shared Back-guard funnel above. `picking`
    // marks a menuitem action in flight holding the guard.
    const entry = { menu, trigger, picking: false };

    const add = (label, iconName, handler, danger = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `plexistash-card-menu-item${danger ? ' plexistash-danger' : ''}`;
        button.setAttribute('role', 'menuitem');
        button.append(createIcon(iconName), document.createTextNode(label));
        button.addEventListener('click', async (event) => {
            event.stopPropagation();
            // Hide first, but hold the Back guard while the action runs,
            // then release it in a finally: a navigation the action pushes
            // above the marker is left alone by the guard instead of being
            // popped over (the app-picker / export-dropdown pattern), a
            // throwing action cannot strand the guard, and a menu (this one
            // or another card's) reopened by the action keeps its guard.
            // entry.picking also stops the keyboard helper's
            // post-activation close from releasing the guard before this
            // finally runs.
            entry.picking = true;
            closeStashCardMenuEntry(entry, { releaseGuard: false });
            try {
                await handler();
            } finally {
                entry.picking = false;
                if (openStashCardMenuEntry === entry && entry.menu.hidden) {
                    closeStashCardMenuEntry(entry);
                }
            }
        });
        menu.appendChild(button);
    };

    add('Preview', 'eye', () => {
        openStashViewer(item, { onDetails: () => void ctx.openSuiteHome(appId, item) });
    });
    add('Details', 'info', () => void ctx.openSuiteHome(appId, item));
    add('Download', 'download-simple', async () => {
        if (!(await downloadStashItem(item))) return;
        window.showToast?.('Download started', 'success');
    });
    add(item.pinned ? 'Unpin' : 'Pin', 'push-pin', async () => {
        const result = await pinStashItem(item.id, !item.pinned);
        if (result?.error) {
            window.showToast?.(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        await ctx.loadDomainHome(appId);
    });
    add('Delete', 'trash', async () => {
        if (!window.confirm(`Delete "${item.title || 'this item'}"?`)) return;
        const result = await deleteStashItem(item.id);
        if (result?.error) {
            window.showToast?.(`Could not delete item: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.stashSelection.delete(String(item.id));
        window.showToast?.('Item deleted', 'success');
        await ctx.loadDomainHome(appId);
    }, true);

    trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        const willOpen = menu.hidden;
        if (willOpen) {
            // Arming hides every sibling menu and retracts its trigger's
            // announced state (this click path stops propagation, so the
            // document-level outside-click reset never runs for it) and
            // registers this card under the shared Back-guard key.
            menu.hidden = false;
            trigger.setAttribute('aria-expanded', 'true');
            armStashCardMenuEntry(entry);
        } else {
            closeStashCardMenuEntry(entry);
        }
    });
    // Arrows / Home / End / type-ahead operate the menu and Escape returns
    // focus to the trigger. The click path above stays intact for pointer
    // use. The keyboard open/close paths bypass the trigger click toggle,
    // so they arm/release the same shared Back guard through onOpen/onClose
    // (onClose is suppressed while a menuitem pick holds the guard).
    makeMenuKeyboardOperable({
        menu,
        trigger,
        onOpen: () => armStashCardMenuEntry(entry),
        onClose: () => closeStashCardMenuEntry(entry),
    });
    wrap.addEventListener('click', (event) => event.stopPropagation());
    wrap.append(trigger, menu);
    return wrap;
}

